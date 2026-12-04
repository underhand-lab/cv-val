import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const [resultPath, bundlePath] = process.argv.slice(2);
if (!resultPath || !bundlePath) throw new Error('Expected result and bundle paths');
await build({
  entryPoints: ['./backend/javascript/models/pipeline/result.ts'], outfile: bundlePath,
  bundle: true, platform: 'node', format: 'esm',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
const { readTargetSchemas, validatePipelineResult } = await import(pathToFileURL(bundlePath).href);
const root = 'public/external/models/v3/yolo11n-ball';
const manifest = JSON.parse(await readFile(`${root}/manifest.json`, 'utf8'));
const schemas = await readTargetSchemas(manifest, path => readFile(`${root}/${path}`, 'utf8'));
validatePipelineResult(JSON.parse(await readFile(resultPath, 'utf8')), manifest, schemas);
console.log('Rust result passed JavaScript pipeline validation');
