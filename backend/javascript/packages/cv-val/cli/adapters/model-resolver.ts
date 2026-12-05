import { access, readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPackageManifest } from '../../../../models/shared/package-manifest';
import { CliException } from '../schema/errors';
import type { CliOptions } from '../schema/types';

async function exists(file: string) {
  return await access(file).then(() => true, () => false);
}

export class ModelResolver {
  constructor(private options: Pick<CliOptions, 'cwd' | 'modelRoot'>) {}

  root(): string {
    if (this.options.modelRoot) return path.resolve(this.options.cwd, this.options.modelRoot);
    const local = path.resolve(this.options.cwd, 'public/external/models');
    if (existsSync(path.join(local, 'v3'))) return local;
    const bundled = fileURLToPath(new URL('./models/', import.meta.url));
    return existsSync(bundled) ? bundled : local;
  }

  async open(id: string) {
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)) return null;
    const directory = path.join(this.root(), 'v3', id);
    const source = await readFile(path.join(directory, 'manifest.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!source) return null;
    const manifest = readPackageManifest(source);
    if (manifest.id !== id) throw new Error(`Bundled model ID does not match directory: ${id}`);
    return { manifest, directory };
  }

  async list() {
    const root = this.root();
    if (!await exists(root)) throw new CliException('MODEL_ROOT_NOT_FOUND', `Model root not found: ${root}`, { root });
    const entries = await readdir(path.join(root, 'v3'), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const models = await Promise.all(entries.filter(entry => entry.isDirectory()).map(async ({ name }) => {
      const bundled = await this.open(name);
      if (!bundled) return null;
      const { manifest, directory } = bundled;
      const assets = await Promise.all(manifest.files.map(async ({ path: file }) =>
        await exists(path.join(directory, file)) ? null : file));
      const missingAssets = assets.filter(file => file !== null);
      return { id: name, version: manifest.version, path: directory, available: !missingAssets.length, missingAssets };
    }));
    return models.filter(model => model !== null).sort((a, b) => a.id.localeCompare(b.id));
  }
}
