import { useEffect, useState } from 'react';
import type { CVValData } from '@backend/cv-val/core/data/cvval-data';

export function useVideoFrame(data: CVValData | null | undefined, index: number) {
    const [loaded, setLoaded] = useState<{ data: CVValData; index: number; image: ImageBitmap }>();
    useEffect(() => {
        if (!data || index < 0 || index >= data.getFrameCnt()) return;
        let active = true;
        void data.readVideoFrame(index).then(image => {
            if (active && image) setLoaded({ data, index, image });
        }).catch(error => {
            if (active) console.error('Failed to read video frame', error);
        });
        return () => { active = false; };
    }, [data, index]);
    return loaded && loaded.data === data && loaded.index === index ? loaded.image : undefined;
}
