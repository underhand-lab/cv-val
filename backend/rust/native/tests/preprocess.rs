#[path = "support/frame_inference.rs"]
mod frame_inference;
use cvval_native::frame_cache::Frame;
use frame_inference::prepare_square;

#[test]
fn centers_non_square_frame_with_black_padding() {
    let frame = Frame {
        index: 0,
        timestamp_ms: 0.0,
        pixels: vec![255; 4 * 2 * 3],
    };
    let output = prepare_square(&frame, 4, 2, 4, 4, true).unwrap();
    assert!(output[0..12].iter().all(|value| *value == 0.0));
    assert!(output[12..36].iter().all(|value| *value == 1.0));
    assert!(output[36..48].iter().all(|value| *value == 0.0));
}
