import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { readZip } from '../../../../../../frontend/desktop/electron/models/package-source';
import { MANIFEST_LIMIT, PACKAGE_LIMIT } from '../../../../models/shared/validation';
import { verifyWasmPackage } from '../../../../models/shared/wasm/package';

export function verifyWasmZip(source: string) {
  return readZip(source, async entries => {
    const files = new Map<string, Uint8Array<ArrayBuffer>>();
    let total = 0;
    for (const [name, entry] of entries) {
      total += entry.size;
      if (total > PACKAGE_LIMIT || (name === 'manifest.json' && entry.size > MANIFEST_LIMIT)) {
        throw new Error('Wasm package exceeds size limit');
      }
      const bytes = new Uint8Array(entry.size);
      let offset = 0;
      await pipeline(await entry.open(), new Writable({
        write(chunk: Buffer, _encoding, callback) {
          if (chunk.length > bytes.length - offset) {
            callback(new Error('Wasm package entry exceeds declared size'));
            return;
          }
          bytes.set(chunk, offset);
          offset += chunk.length;
          callback();
        },
      }));
      if (offset !== bytes.length) throw new Error('Incomplete Wasm package entry');
      files.set(name, bytes);
    }
    return verifyWasmPackage(files);
  });
}
