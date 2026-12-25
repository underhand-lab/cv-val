use cvval_native::video_ffmpeg::decode_to_cache;
use ffmpeg_next as ffmpeg;
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::atomic::AtomicBool,
};

const WIDTH: u32 = 64;
const HEIGHT: u32 = 48;
const FRAMES: usize = 100;
const KEYFRAME_INTERVAL: usize = 12;

/// Writes an MPEG-4 video with B-frames, so decode and presentation order differ.
fn write_video(path: &Path) {
    ffmpeg::init().unwrap();
    let mut output = ffmpeg::format::output(path).unwrap();
    let codec = ffmpeg::encoder::find(ffmpeg::codec::Id::MPEG4).unwrap();
    let mut settings = ffmpeg::codec::context::Context::new_with_codec(codec)
        .encoder()
        .video()
        .unwrap();
    settings.set_width(WIDTH);
    settings.set_height(HEIGHT);
    settings.set_format(ffmpeg::format::Pixel::YUV420P);
    settings.set_time_base((1, 30));
    settings.set_frame_rate(Some((30, 1)));
    settings.set_gop(KEYFRAME_INTERVAL as u32);
    settings.set_max_b_frames(2);
    settings.set_flags(ffmpeg::codec::Flags::GLOBAL_HEADER);
    let mut encoder = settings.open_as(codec).unwrap();
    let mut stream = output.add_stream(codec).unwrap();
    stream.set_parameters(&encoder);
    output.write_header().unwrap();
    let time_base = output.stream(0).unwrap().time_base();
    let mut drain = |encoder: &mut ffmpeg::encoder::Video| {
        let mut packet = ffmpeg::Packet::empty();
        while encoder.receive_packet(&mut packet).is_ok() {
            packet.set_stream(0);
            packet.set_duration(1);
            packet.rescale_ts((1, 30), time_base);
            packet.write_interleaved(&mut output).unwrap();
        }
    };
    for index in 0..FRAMES {
        let mut frame = ffmpeg::frame::Video::new(ffmpeg::format::Pixel::YUV420P, WIDTH, HEIGHT);
        frame.set_pts(Some(index as i64));
        for plane in 0..3 {
            for (offset, value) in frame.data_mut(plane).iter_mut().enumerate() {
                *value = (offset / 7 + index * (plane + 2)) as u8;
            }
        }
        encoder.send_frame(&frame).unwrap();
        drain(&mut encoder);
    }
    encoder.send_eof().unwrap();
    drain(&mut encoder);
    output.write_trailer().unwrap();
}

struct Service {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}

impl Service {
    fn start() -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_cvval-cli"))
            .arg("frame-service")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        Self {
            input: child.stdin.take().unwrap(),
            output: BufReader::new(child.stdout.take().unwrap()),
            child,
        }
    }

    fn send(&mut self, request: Value) {
        writeln!(self.input, "{request}").unwrap();
    }

    fn receive(&mut self) -> (Value, Vec<u8>) {
        let mut line = String::new();
        assert_ne!(self.output.read_line(&mut line).unwrap(), 0);
        let reply: Value = serde_json::from_str(&line).unwrap();
        let mut pixels = vec![0; reply["bytes"].as_u64().unwrap_or(0) as usize];
        self.output.read_exact(&mut pixels).unwrap();
        (reply, pixels)
    }

    fn request(&mut self, request: Value) -> (Value, Vec<u8>) {
        self.send(request);
        self.receive()
    }

    fn finish(mut self) {
        drop(self.input);
        assert!(self.child.wait().unwrap().success());
    }
}

struct Fixture {
    directory: PathBuf,
    video: PathBuf,
    pixels: Vec<u8>,
    times: Vec<f64>,
}

impl Fixture {
    fn new(name: &str) -> Self {
        let directory =
            std::env::temp_dir().join(format!("cvval-frame-service-{name}-{}", std::process::id()));
        fs::create_dir_all(&directory).unwrap();
        let (video, cache) = (directory.join("video.mp4"), directory.join("frames.rgb"));
        write_video(&video);
        decode_to_cache(&video, &cache, None, &AtomicBool::new(false)).unwrap();
        let times = fs::read(directory.join("frames.rgb.pts")).unwrap();
        Self {
            pixels: fs::read(cache).unwrap(),
            times: times
                .chunks_exact(8)
                .map(|bytes| f64::from_le_bytes(bytes.try_into().unwrap()))
                .collect(),
            directory,
            video,
        }
    }

    fn check(&self, reply: &Value, pixels: &[u8], index: usize) {
        assert_eq!(reply["kind"], "frame", "{reply}");
        assert_eq!(reply["index"], index);
        assert!((reply["timestampMs"].as_f64().unwrap() - self.times[index]).abs() < 1e-6);
        let size = (WIDTH * HEIGHT * 3) as usize;
        assert!(
            pixels == &self.pixels[index * size..(index + 1) * size],
            "Frame {index} differs from the cached one"
        );
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.directory);
    }
}

#[test]
fn serves_the_same_frames_as_the_cache() {
    let fixture = Fixture::new("frames");
    assert_eq!(fixture.times.len(), FRAMES);
    // The small limit leaves one frame on each side and forces constant refills.
    for max_bytes in [Value::Null, json!(1)] {
        let mut service = Service::start();
        let open = json!({"op":"open","id":1,"input":fixture.video,"maxBytes":max_bytes});
        let (opened, _) = service.request(open);
        assert_eq!(opened["kind"], "opened", "{opened}");
        assert_eq!(opened["video"]["frameCount"], FRAMES);
        assert_eq!(opened["video"]["width"], WIDTH);
        let jumps = (0..FRAMES).map(|step| step * 37 % FRAMES);
        for index in (0..FRAMES).chain((0..FRAMES).rev()).chain(jumps) {
            let (reply, pixels) = service.request(json!({"op":"frame","id":2,"index":index}));
            fixture.check(&reply, &pixels, index);
        }
        for index in [0, 5, 12, 47, FRAMES - 1] {
            let (reply, pixels) = service.request(json!({"op":"preview","id":3,"index":index}));
            let keyframe = reply["index"].as_u64().unwrap() as usize;
            assert!(keyframe <= index && index - keyframe < KEYFRAME_INTERVAL + 3);
            fixture.check(&reply, &pixels, keyframe);
        }
        service.finish();
    }
}

#[test]
fn answers_every_request_and_always_serves_the_last_one() {
    let fixture = Fixture::new("order");
    let mut service = Service::start();
    let (reply, _) = service.request(json!({"op":"frame","id":1,"index":0}));
    assert_eq!(reply["message"], "No video is open");
    let (reply, _) = service.request(json!({"op":"open","id":2,"input":"missing.mp4"}));
    assert_eq!((&reply["kind"], &reply["id"]), (&json!("error"), &json!(2)));
    let (reply, _) = service.request(json!({"op":"open","id":3,"input":fixture.video}));
    assert_eq!(reply["kind"], "opened");
    let (reply, _) = service.request(json!({"op":"frame","id":4,"index":FRAMES}));
    assert_eq!(reply["message"], "Video frame is out of range");

    let targets: Vec<usize> = (0..60).map(|step| step * 41 % FRAMES).collect();
    for (id, index) in targets.iter().enumerate() {
        service.send(json!({"op":"frame","id":100 + id,"index":index}));
    }
    for (id, index) in targets.iter().enumerate() {
        let (reply, pixels) = service.receive();
        assert_eq!(reply["id"], 100 + id);
        if reply["kind"] != "superseded" || id == targets.len() - 1 {
            fixture.check(&reply, &pixels, *index);
        }
    }
    // Closing the input must end the service even while a frame is pending.
    service.send(json!({"op":"frame","id":200,"index":50}));
    service.finish();
}
