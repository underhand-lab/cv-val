import path from 'node:path';
import { CliException } from './schema/errors';
import { CliCommand, CliOptions, OutputFormat } from './schema/types';

const COMMANDS = new Set(['inspect', 'validate', 'export', 'models']);
const FORMATS = new Set(['json', 'csv']);

export function helpText(): string {
  return `Usage: cv-val <inspect|validate|export|models> --input <file> [options]

Options:
  --input <file>     Analysis file path
  --output <file>    Export output path
  --format <json|csv>
  --json             Print machine-readable JSON result
  --quiet            Suppress non-result logs
  --verbose          Print extra diagnostics to stderr
  --config <file>    Config file path
  --cwd <dir>        Working directory
  --model-root <dir> Model asset root
  --help             Show help
  --version          Show version`;
}

function readValue(args: string[], index: number, name: string): string {
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new CliException('MISSING_OPTION_VALUE', `${name} requires a value`);
  return value;
}

export function parseOptions(args: string[]): CliOptions {
  const options: CliOptions = {
    json: false,
    quiet: false,
    verbose: false,
    cwd: process.cwd(),
    help: false,
    version: false,
    explicit: {},
  };

  let index = 0;
  if (args[0] && !args[0].startsWith('--')) {
    if (!COMMANDS.has(args[0])) throw new CliException('UNKNOWN_COMMAND', `Unknown command: ${args[0]}`, { command: args[0] }, 2);
    options.command = args[0] as CliCommand;
    index = 1;
  }

  for (; index < args.length; index += 1) {
    const arg = args[index];
    switch (arg) {
      case '--input':
        options.input = readValue(args, index, arg);
        index += 1;
        break;
      case '--output':
        options.output = readValue(args, index, arg);
        index += 1;
        break;
      case '--format': {
        const format = readValue(args, index, arg);
        if (!FORMATS.has(format)) throw new CliException('INVALID_FORMAT', `Invalid format: ${format}`, { format }, 2);
        options.format = format as OutputFormat;
        options.explicit.format = true;
        index += 1;
        break;
      }
      case '--json':
        options.json = true;
        options.explicit.json = true;
        break;
      case '--quiet':
        options.quiet = true;
        options.explicit.quiet = true;
        break;
      case '--verbose':
        options.verbose = true;
        options.explicit.verbose = true;
        break;
      case '--config':
        options.config = readValue(args, index, arg);
        index += 1;
        break;
      case '--cwd':
        options.cwd = path.resolve(readValue(args, index, arg));
        options.explicit.cwd = true;
        index += 1;
        break;
      case '--model-root':
        options.modelRoot = readValue(args, index, arg);
        options.explicit.modelRoot = true;
        index += 1;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--version':
      case '-v':
        options.version = true;
        break;
      default:
        throw new CliException('UNKNOWN_OPTION', `Unknown option: ${arg}`, { option: arg }, 2);
    }
  }

  return options;
}
