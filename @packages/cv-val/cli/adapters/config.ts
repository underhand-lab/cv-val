import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { CliConfig, CliOptions } from '../schema/types';
import { CliException } from '../schema/errors';

const CONFIG_NAMES = ['cv-val.config.json', '.cv-valrc.json'];

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readConfig(filePath: string): Promise<CliConfig> {
  try {
    return JSON.parse(await readFile(filePath, 'utf8')) as CliConfig;
  } catch (error) {
    throw new CliException('INVALID_CONFIG', `Failed to read config: ${filePath}`, { error });
  }
}

export async function loadConfig(options: CliOptions): Promise<CliOptions> {
  const explicitPath = options.config ? path.resolve(options.cwd, options.config) : undefined;
  let discoveredPath: string | undefined;

  if (!explicitPath) {
    for (const name of CONFIG_NAMES) {
      const candidate = path.join(options.cwd, name);
      if (await fileExists(candidate)) {
        discoveredPath = candidate;
        break;
      }
    }
  }

  const configPath = explicitPath ?? discoveredPath;
  const config = configPath ? await readConfig(configPath) : {};
  const envDefaults = {
    json: process.env.CV_VAL_JSON === '1',
    quiet: process.env.CV_VAL_QUIET === '1',
    verbose: process.env.CV_VAL_VERBOSE === '1',
    format: process.env.CV_VAL_FORMAT as CliOptions['format'] | undefined,
    modelRoot: process.env.CV_VAL_MODEL_ROOT,
  };

  return {
    ...options,
    json: options.explicit.json ? options.json : (envDefaults.json || config.defaults?.json || false),
    quiet: options.explicit.quiet ? options.quiet : (envDefaults.quiet || config.defaults?.quiet || false),
    verbose: options.explicit.verbose ? options.verbose : (envDefaults.verbose || config.defaults?.verbose || false),
    format: options.explicit.format ? options.format : (envDefaults.format ?? config.defaults?.format ?? options.format),
    mock: options.explicit.mock ? options.mock : options.mock,
    modelRoot: options.explicit.modelRoot
      ? options.modelRoot
      : (envDefaults.modelRoot ?? config.defaults?.modelRoot ?? options.modelRoot),
  };
}
