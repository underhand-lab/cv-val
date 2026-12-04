use cvval_native::frame_cache::FrameCache;
use std::fs::{self, OpenOptions};
use std::io::{Seek, SeekFrom, Write};

#[test]
fn reads_only_published_frames_in_order() {
    let path = std::env::temp_dir().join(format!("cvval-frame-cache-{}", std::process::id()));
    fs::create_dir_all(&path).unwrap();
    let pixels_path = path.join("frames");
    let timestamps_path = path.join("timestamps");
    let mut pixels = OpenOptions::new()
        .create(true)
        .truncate(true)
        .read(true)
        .write(true)
        .open(&pixels_path)
        .unwrap();
    let mut timestamps = OpenOptions::new()
        .create(true)
        .truncate(true)
        .read(true)
        .write(true)
        .open(&timestamps_path)
        .unwrap();
    let mut cache = FrameCache::new(
        pixels.try_clone().unwrap(),
        timestamps.try_clone().unwrap(),
        1,
        1,
    )
    .unwrap();

    pixels.write_all(&[1, 2, 3, 4, 5, 6]).unwrap();
    assert!(cache.next_ready().unwrap().is_none());
    timestamps.write_all(&7.5_f64.to_le_bytes()).unwrap();
    let first = cache.next_ready().unwrap().unwrap();
    assert_eq!(
        (first.index, first.timestamp_ms, first.pixels),
        (0, 7.5, vec![1, 2, 3])
    );
    assert!(cache.next_ready().unwrap().is_none());
    timestamps.seek(SeekFrom::End(0)).unwrap();
    timestamps.write_all(&7.5_f64.to_le_bytes()).unwrap();
    let second = cache.next_ready().unwrap().unwrap();
    assert_eq!(
        (second.index, second.timestamp_ms, second.pixels),
        (1, 7.5, vec![4, 5, 6])
    );
    drop(cache);
    drop(pixels);
    drop(timestamps);
    fs::remove_dir_all(path).unwrap();
}

#[test]
fn waits_for_published_frames_before_end_and_honors_cancellation() {
    use cvval_native::frame_cache::CacheEvent;
    use std::sync::atomic::AtomicBool;

    let path = std::env::temp_dir().join(format!("cvval-frame-end-{}", std::process::id()));
    fs::create_dir_all(&path).unwrap();
    let pixels_path = path.join("frames");
    let timestamps_path = path.join("timestamps");
    let end_path = path.join("frames.end");
    fs::write(&pixels_path, [7, 8, 9]).unwrap();
    fs::write(&timestamps_path, 12_f64.to_le_bytes()).unwrap();
    fs::write(&end_path, r#"{"error":"decoder failed"}"#).unwrap();
    let mut cache = FrameCache::new(
        fs::File::open(&pixels_path).unwrap(),
        fs::File::open(&timestamps_path).unwrap(),
        1,
        1,
    )
    .unwrap();
    let cancelled = AtomicBool::new(false);
    match cache.wait_next(&end_path, &cancelled).unwrap() {
        CacheEvent::Frame(frame) => assert_eq!(frame.pixels, [7, 8, 9]),
        CacheEvent::End => panic!("Published frame must precede end marker"),
    }
    let error = match cache.wait_next(&end_path, &cancelled) {
        Err(error) => error,
        Ok(_) => panic!("Expected decoder failure"),
    };
    assert_eq!(error.to_string(), "decoder failed");
    fs::write(&end_path, "{}").unwrap();
    assert!(matches!(
        cache.wait_next(&end_path, &cancelled),
        Ok(CacheEvent::End)
    ));
    cancelled.store(true, std::sync::atomic::Ordering::Release);
    assert!(
        matches!(cache.wait_next(&end_path, &cancelled), Err(error) if error.kind() == std::io::ErrorKind::Interrupted)
    );
    drop(cache);
    fs::remove_dir_all(path).unwrap();
}
