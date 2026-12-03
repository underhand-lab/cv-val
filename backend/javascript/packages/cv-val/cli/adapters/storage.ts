import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CliException } from '../schema/errors';

export interface AnalysisStorageAdapter {
  resolve(filePath: string): string;
  read(filePath: string): Promise<Buffer>;
  write(filePath: string, data: string | Buffer): Promise<string>;
}

export class NodeAnalysisStorageAdapter implements AnalysisStorageAdapter {
  constructor(private cwd: string) {}

  resolve(filePath: string): string {
    return path.resolve(this.cwd, filePath);
  }

  async read(filePath: string): Promise<Buffer> {
    const resolved = this.resolve(filePath);
    try {
      return await readFile(resolved);
    } catch (error) {
      throw new CliException('STORAGE_READ_FAILED', `Failed to read file: ${resolved}`, { error });
    }
  }

  async write(filePath: string, data: string | Buffer): Promise<string> {
    const resolved = this.resolve(filePath);
    try {
      await mkdir(path.dirname(resolved), { recursive: true });
      await writeFile(resolved, data);
      return resolved;
    } catch (error) {
      throw new CliException('STORAGE_WRITE_FAILED', `Failed to write file: ${resolved}`, { error });
    }
  }
}
