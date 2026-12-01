import { cp, readFile } from 'node:fs/promises';
import path from 'node:path';

export async function copyNativeVideo(directory) {
  const root = process.cwd();
  const copied = new Set();
  async function copy(name, parent, optional = false) {
    let folder = parent;
    let source;
    let manifest;
    while (true) {
      const candidate = path.join(folder, 'node_modules', name);
      try {
        manifest = JSON.parse(await readFile(path.join(candidate, 'package.json'), 'utf8'));
        source = candidate;
        break;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (folder === root) break;
      folder = path.dirname(folder);
    }
    if (!source) {
      if (optional) return;
      throw new Error(`Missing desktop video dependency: ${name}`);
    }
    if (copied.has(source)) return;
    copied.add(source);
    await cp(source, path.join(directory, path.relative(root, source)), { recursive: true });
    for (const dependency of Object.keys(manifest.dependencies ?? {})) await copy(dependency, source);
    for (const dependency of Object.keys(manifest.optionalDependencies ?? {})) await copy(dependency, source, true);
  }
  await copy('@mediabunny/server', root);
  await copy('mediabunny', root);
}
