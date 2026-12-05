import manifests from 'virtual:cvval-model-manifests';
import { modelAssetUrl } from '@apps/common/modelAssetUrl';
import type { ModelListing } from '../../../../backend/javascript/models/shared/contract';
import { readPipelineManifest } from '@backend/pipeline/manifest';

const mobile = import.meta.env.MODE === 'mobile';
const remoteRoot = import.meta.env.VITE_WEB_MODEL_BASE_URL?.trim().replace(/\/+$/, '');
const packages = Object.entries(manifests).map(([id, source]) => {
    const manifest = readPipelineManifest(source);
    const directory = `v3/${manifest.id}`;
    if (manifest.id !== id) {
        throw new Error(`Unexpected bundled pipeline ID: ${id}`);
    }
    const bundled = !mobile || manifest.id === 'mediapipe-pose-lite';
    return {
        manifest, bundled, available: bundled || Boolean(remoteRoot),
        asset: (path: string) => mobile && !bundled ? `${remoteRoot}/${directory}/${path}` : modelAssetUrl(`${directory}/${path}`),
    };
});

export function listBundledPipelines(): ModelListing[] {
    return packages.map(({ manifest, bundled, available }) => ({
        id: manifest.id, version: manifest.version, label: manifest.label,
        resultLabels: Object.keys(manifest.targets),
        size: manifest.files.reduce((sum, file) => sum + file.size, 0), available, bundled,
    }));
}

export function getBundledPipeline(id: string, version?: string) {
    return packages.find(({ manifest, available }) => available && manifest.id === id &&
        (version === undefined || manifest.version === version));
}
