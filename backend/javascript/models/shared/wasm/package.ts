import Ajv from 'ajv';
import schema from '../../../../../docs/model-packages/wasm-manifest.schema.json';
import type { ModelResultType } from '../contract';
import { MANIFEST_LIMIT, PACKAGE_LIMIT, validPath } from '../validation';
import { compilePackage, verifyAssetHash } from './compile-package';

export interface WasmManifest {
  schemaVersion: 2;
  id: string;
  version: string;
  label: string;
  resultType: ModelResultType;
  backend: { abiVersion: 1; path: 'assets/backend.wasm'; reuse?: 'stateless' | 'reset' };
  engine?: {
    abiVersion: 1;
    cpu: string;
    gpu?: { path: string; capability: string };
    /** Used by the native host only. Its ONNX Runtime runs the models for the engine. */
    onnx?: { path: string; models: { path: string; everyFrame: boolean }[] };
    functions: string[];
  };
  model: string;
  config?: string;
  files: { path: string; size: number; sha256: string }[];
}

const validate = new Ajv({ ownProperties: true }).compile(schema);
const decoder = new TextDecoder('utf-8', { fatal: true });

/** Files that JavaScript hosts neither download nor load. */
export function nativeOnlyFiles(manifest: WasmManifest) {
  const onnx = manifest.engine?.onnx;
  return new Set(onnx ? [onnx.path, ...onnx.models.map(model => model.path)] : []);
}

export function readWasmManifest(data: unknown): WasmManifest {
  if (!validate(data)) throw new Error('Invalid v2 Wasm model manifest');
  const manifest = data as WasmManifest;
  const expected = new Set(manifest.files.map(file => file.path));
  const entrypoints = [manifest.backend.path, manifest.model, ...(manifest.config ? [manifest.config] : [])];
  if (manifest.engine) {
    entrypoints.push(manifest.engine.cpu);
    if (manifest.engine.gpu) entrypoints.push(manifest.engine.gpu.path);
    entrypoints.push(...nativeOnlyFiles(manifest));
  }
  if (!validPath(`assets/${manifest.id}`) || expected.has('manifest.json') ||
      [...expected].some(path => !validPath(path)) ||
      manifest.files.reduce((total, file) => total + file.size, 0) > PACKAGE_LIMIT ||
      expected.size !== manifest.files.length ||
      new Set(entrypoints).size !== entrypoints.length || !entrypoints.every(path => expected.has(path))) {
    throw new Error('Invalid model asset declarations');
  }
  return manifest;
}

export async function verifyWasmPackage(files: ReadonlyMap<string, Uint8Array<ArrayBuffer>>) {
  const source = files.get('manifest.json');
  if (!source || source.byteLength > MANIFEST_LIMIT) throw new Error('Missing or oversized manifest');
  const manifest = readWasmManifest(JSON.parse(decoder.decode(source)));
  if (files.size !== manifest.files.length + 1) throw new Error('Unexpected package file list');

  let total = source.byteLength;
  const assets = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const declaration of manifest.files) {
    const asset = files.get(declaration.path);
    if (declaration.path === 'manifest.json' || !validPath(declaration.path) ||
        !asset || asset.byteLength !== declaration.size) throw new Error('Invalid model asset');
    total += asset.byteLength;
    if (total > PACKAGE_LIMIT) throw new Error('Wasm model package exceeds limit');
    const copy = Uint8Array.from(asset);
    await verifyAssetHash(declaration, copy);
    assets.set(declaration.path, copy);
  }
  return compilePackage(manifest, assets);
}

export type VerifiedWasmPackage = Awaited<ReturnType<typeof verifyWasmPackage>>;
