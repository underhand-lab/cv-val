import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { CliException } from '../schema/errors';

export interface CliInputAdapter {
  resolve(inputPath: string): string;
  read(inputPath: string): Promise<Buffer>;
  stat(inputPath: string): Promise<{ path: string; size: number }>;
}

export class NodeCliInputAdapter implements CliInputAdapter {
  constructor(private cwd: string) {}

  resolve(inputPath: string): string {
    return path.resolve(this.cwd, inputPath);
  }

  async read(inputPath: string): Promise<Buffer> {
    const resolved = this.resolve(inputPath);
    try {
      return await readFile(resolved);
    } catch (error) {
      throw new CliException('INPUT_READ_FAILED', `Failed to read input: ${resolved}`, { error });
    }
  }

  async stat(inputPath: string): Promise<{ path: string; size: number }> {
    const resolved = this.resolve(inputPath);
    try {
      const info = await stat(resolved);
      return { path: resolved, size: info.size };
    } catch (error) {
      throw new CliException('INPUT_STAT_FAILED', `Failed to stat input: ${resolved}`, { error });
    }
  }
}
