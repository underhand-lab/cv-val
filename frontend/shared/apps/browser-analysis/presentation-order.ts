export function createPresentationOrder<T extends { timestampUs: number }>(timestamps: number[]) {
    timestamps.sort((a, b) => a - b);
    const expected = new Set(timestamps);
    const pending = new Map<number, T[]>();
    let index = 0;
    let lastEmitted = -Infinity;
    let waitForEnd = false;

    function* emit(frames: T[]) {
        for (const frame of frames) {
            lastEmitted = frame.timestampUs;
            yield frame;
        }
    }

    return {
        push(frame: T) {
            if (frame.timestampUs < lastEmitted) throw new Error('Decoded frame precedes the video track timeline');
            if (!expected.has(frame.timestampUs)) waitForEnd = true;
            const group = pending.get(frame.timestampUs);
            if (group) group.push(frame);
            else pending.set(frame.timestampUs, [frame]);
        },
        *ready() {
            if (waitForEnd) return;
            while (index < timestamps.length) {
                const timestamp = timestamps[index];
                const frames = pending.get(timestamp);
                if (!frames?.length) break;
                const frame = frames.shift()!;
                if (!frames.length) pending.delete(timestamp);
                index++;
                lastEmitted = timestamp;
                yield frame;
            }
        },
        *finish() {
            // A packet may produce no frame. Release remaining decoded frames in order at EOF.
            const times = Array.from(pending.keys()).sort((a, b) => a - b);
            for (const time of times) {
                const frames = pending.get(time)!;
                pending.delete(time);
                yield* emit(frames);
            }
        },
        close(dispose: (frame: T) => void) {
            for (const frames of pending.values()) frames.forEach(dispose);
            pending.clear();
        },
    };
}
