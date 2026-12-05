import type { ModelTransfer } from '../../../../models/shared/contract';
import { homedir } from 'node:os';
import { lstat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ModelStore } from '../../../../../../frontend/desktop/electron/models/store';
import { ModelResolver } from './model-resolver';
import type { CliOptions } from '../schema/types';

export function cliModelStore(bundledRoot?: string): ModelStore {
  return new ModelStore(path.resolve(process.env.CV_VAL_MODEL_STORE ?? path.join(homedir(), '.cv-val', 'models')), bundledRoot);
}

export function existingCliModelStore(): ModelStore | undefined {
  const root = path.resolve(process.env.CV_VAL_MODEL_STORE ?? path.join(homedir(), '.cv-val', 'models'));
  return existsSync(path.join(root, 'index.json')) ? new ModelStore(root) : undefined;
}

export async function installModel(options: CliOptions) {
  const source = path.resolve(options.cwd, options.addModel!);
  const stat = await lstat(source);
  return installModelPackage(cliModelStore(new ModelResolver(options).root()), source, stat.isDirectory() ? 'folder' : 'zip');
}

export function installModelPackage(store: ModelStore, source: string, kind: 'folder' | 'zip', transfer?: ModelTransfer) {
  return store.install(source, kind, undefined, transfer);
}
