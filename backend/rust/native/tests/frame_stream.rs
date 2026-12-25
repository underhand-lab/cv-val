use cvval_native::{
    frame_cache::{CacheEvent, FrameCache, FrameSource},
    frame_stream::{uncacheable_frames, FrameStream},
    video_ffmpeg::{decode_to_cache, is_cache_limit_error},
};
use std::{fs, fs::File, path::Path, sync::atomic::AtomicBool};

fn frames(source: &mut dyn FrameSource) -> Vec<(u64, f64, Vec<u8>)> {
    let mut frames = Vec::new();
    let idle = AtomicBool::new(false);
    while let CacheEvent::Frame(frame) = source.wait_next(Path::new(""), &idle).unwrap() {
        frames.push((frame.index, frame.timestamp_ms, frame.pixels));
    }
    frames
}

/// One test, since the limit is read from the process environment.
#[test]
fn streams_the_same_frames_as_the_cache() {
    let video =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../scripts/fixtures/cli-video.webm");
    let directory = std::env::temp_dir().join(format!("cvval-frame-stream-{}", std::process::id()));
    fs::create_dir_all(&directory).unwrap();
    let (cache, idle) = (directory.join("frames"), AtomicBool::new(false));
    let info = decode_to_cache(&video, &cache, None, &idle).unwrap();
    let mut saved = FrameCache::new(
        File::open(&cache).unwrap(),
        File::open(directory.join("frames.pts")).unwrap(),
        info.width,
        info.height,
    )
    .unwrap()
    .with_end_index(info.frame_count);
    let expected = frames(&mut saved);
    assert!(expected.len() > 1);

    let mut stream = FrameStream::open(&video, None).unwrap();
    assert_eq!(
        (stream.video.width, stream.video.height),
        (info.width, info.height)
    );
    assert!(frames(&mut stream) == expected);
    assert!(frames(&mut FrameStream::open(&video, Some(1)).unwrap()) == expected[..1]);

    // Dropping a stream that is still decoding must not hang.
    drop(FrameStream::open(&video, None).unwrap());
    let error = match FrameStream::open(&video, None)
        .unwrap()
        .next(&AtomicBool::new(true))
    {
        Err(error) => error,
        Ok(_) => panic!("Expected the stream to be cancelled"),
    };
    assert_eq!(error.kind(), std::io::ErrorKind::Interrupted);

    assert_eq!(uncacheable_frames(&video).unwrap(), None);
    std::env::set_var("CVVAL_FRAME_CACHE_LIMIT", "1000");
    assert_eq!(uncacheable_frames(&video).unwrap(), Some(info.frame_count));
    let error = match decode_to_cache(&video, &cache, None, &idle) {
        Err(error) => error.to_string(),
        Ok(_) => panic!("Expected the cache limit to apply"),
    };
    assert!(is_cache_limit_error(&error), "{error}");
    fs::remove_dir_all(directory).unwrap();
}
