import { useEffect, useState } from 'react';
import type { CVValData, VideoFrameLease } from '@backend/cv-val/core/data/cvval-data';

export function useVideoFrame(data: CVValData | null | undefined, index: number) {
    const [loaded, setLoaded] = useState<{ data: CVValData; index: number; image: ImageBitmap }>();
    useEffect(() => {
        if (!data || index < 0 || index >= data.getFrameCnt()) return;
        let active = true;
        let lease: VideoFrameLease | undefined;
        void data.acquireVideoFrame(index).then(frame => {
            if (!active) frame?.release();
            else if (frame) {
                lease = frame;
                setLoaded({ data, index, image: frame.image });
            }
        }).catch(error => {
            if (active) console.error('Failed to read video frame', error);
        });
        return () => { active = false; lease?.release(); };
    }, [data, index]);
    return loaded && loaded.data === data && loaded.index === index ? loaded.image : undefined;
}
