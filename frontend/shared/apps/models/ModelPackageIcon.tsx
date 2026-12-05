import { useEffect, useState } from 'react';
import { getBundledPipeline } from './bundled-pipelines';
import { getModelStorage } from './desktop';
import { checkedBytes, fetchBytes } from './storage/bytes';
import { PIPELINE_ICON_LIMIT } from '@backend/pipeline/manifest';

export interface ModelIconSource {
    id: string;
    version: string;
    icon?: string;
    installed?: boolean;
}

export default function ModelPackageIcon({ model, fallback }: { model: ModelIconSource; fallback: React.ReactNode }) {
    const { id, version, icon, installed } = model;
    const [image, setImage] = useState<{ key: string; url: string }>();
    const key = JSON.stringify([id, version, icon, installed]);
    useEffect(() => {
        if (!icon) return;
        const controller = new AbortController();
        let url: string | undefined;
        const load = async () => {
            const bundled = installed ? undefined : getBundledPipeline(id, version);
            const lease = installed ? await getModelStorage().acquire(id) : undefined;
            try {
                const manifest = bundled?.manifest ?? lease?.model.pipeline;
                const file = manifest?.version === version && manifest.icon === icon
                    ? manifest.files.find(asset => asset.path === icon) : undefined;
                const asset = bundled?.asset(icon) ?? lease?.asset(icon);
                if (!file || !asset || file.size > PIPELINE_ICON_LIMIT || controller.signal.aborted) return;
                const stream = await fetchBytes(new URL(asset, document.baseURI), file.size, 10_000, controller.signal);
                const verified = await checkedBytes(stream, file.size, file, controller.signal);
                const svg = await new Response(verified).blob();
                if (!controller.signal.aborted) {
                    url = URL.createObjectURL(svg.slice(0, svg.size, 'image/svg+xml'));
                    setImage({ key, url });
                }
            } finally {
                await lease?.release();
            }
        };
        void load().catch(() => { /* The default icon remains available. */ });
        return () => {
            controller.abort();
            if (url) URL.revokeObjectURL(url);
        };
    }, [id, version, icon, installed, key]);

    return image?.key === key
        ? <img className="polo-action-icon" src={image.url} alt="" onError={() => setImage(undefined)} />
        : fallback;
}
