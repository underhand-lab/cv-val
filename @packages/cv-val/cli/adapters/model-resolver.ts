import { access, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CliException } from '../schema/errors';
import { CliOptions } from '../schema/types';

const RUNTIME_FILES = [
  'mediapipe/wasm/vision_wasm_internal.wasm',
  'mediapipe/wasm/vision_wasm_internal.js',
];

const REQUIRED_ASSETS: Record<string, string[]> = {
  'mediapipe/pose_landmarker_lite.task': ['mediapipe/pose_landmarker_lite.task'],
  'mediapipe/pose_landmarker_full.task': ['mediapipe/pose_landmarker_full.task'],
  'mediapipe/pose_landmarker_heavy.task': ['mediapipe/pose_landmarker_heavy.task'],
  'yolo11/yolo11n_web_model': ['yolo11/yolo11n_web_model/model.json'],
  'yolo11/yolo11n-seg_web_model': ['yolo11/yolo11n-seg_web_model/model.json'],
  'yolo26/yolo26n_web_model': ['yolo26/yolo26n_web_model/model.json'],
};

export interface ModelInfo {
  id: string;
  path: string;
  available: boolean;
  missingAssets: string[];
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export class ModelResolver {
  constructor(private options: Pick<CliOptions, 'cwd' | 'modelRoot'>) {}

  root(): string {
    if (this.options.modelRoot) return path.resolve(this.options.cwd, this.options.modelRoot);
    const local = path.resolve(this.options.cwd, 'public/external/models');
    if (existsSync(local)) return local;
    const bundled = fileURLToPath(new URL('./models/', import.meta.url));
    return existsSync(bundled) ? bundled : local;
  }

  async requireRoot(): Promise<string> {
    const root = this.root();
    if (!(await exists(root))) throw new CliException('MODEL_ROOT_NOT_FOUND', `Model root not found: ${root}`, { root });
    return root;
  }

  async list(): Promise<ModelInfo[]> {
    const root = await this.requireRoot();
    await this.requireRuntime(root);
    const discovered = await this.discoverTensorflowModels(root);
    const entries = { ...discovered, ...REQUIRED_ASSETS };
    return Promise.all(Object.entries(entries).sort(([left], [right]) => left.localeCompare(right)).map(async ([id, assets]) => {
      const missingAssets = [];
      for (const asset of assets) {
        if (!(await exists(path.join(root, asset)))) missingAssets.push(asset);
      }
      return {
        id,
        path: path.join(root, id),
        available: missingAssets.length === 0,
        missingAssets,
      };
    }));
  }

  async resolve(id: string): Promise<ModelInfo> {
    const models = await this.list();
    const model = models.find((item) => item.id === id);
    if (!model) throw new CliException('MODEL_NOT_FOUND', `Model not found: ${id}`, { id });
    if (model.missingAssets.length > 0) {
      throw new CliException('MODEL_ASSET_MISSING', `Model asset missing: ${id}`, model);
    }
    return model;
  }

  private async requireRuntime(root: string): Promise<void> {
    const missing = [];
    for (const runtime of RUNTIME_FILES) {
      if (!(await exists(path.join(root, runtime)))) missing.push(runtime);
    }
    if (missing.length > 0) {
      throw new CliException('MODEL_RUNTIME_MISSING', 'Model runtime assets are missing', { root, missing });
    }
  }

  private async discoverTensorflowModels(root: string): Promise<Record<string, string[]>> {
    const models: Record<string, string[]> = {};
    for (const family of await this.safeReadDir(root)) {
      const familyPath = path.join(root, family);
      for (const candidate of await this.safeReadDir(familyPath)) {
        const id = `${family}/${candidate}`;
        const modelJson = `${id}/model.json`;
        if (await exists(path.join(root, modelJson))) models[id] = [modelJson];
      }
    }
    return models;
  }

  private async safeReadDir(dir: string): Promise<string[]> {
    try {
      return await readdir(dir);
    } catch {
      return [];
    }
  }
}
