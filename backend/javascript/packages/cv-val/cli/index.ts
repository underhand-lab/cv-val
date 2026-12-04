#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { loadConfig } from './adapters/config';
import { analyzeCommand } from './commands/analyze';
import { exportCommand } from './commands/export';
import { inspectCommand } from './commands/inspect';
import { modelsCommand } from './commands/models';
import { validateCommand } from './commands/validate';
import { CliException, toCliException } from './schema/errors';
import { failure, printResult } from './schema/output';
import { parseOptions, helpText } from './options';

async function readVersion(): Promise<string> {
  const pkg = JSON.parse(await readFile('package.json', 'utf8')) as { version?: string };
  return pkg.version ?? '0.0.0';
}

async function run(argv: string[]): Promise<number> {
  const startedAt = Date.now();
  let json = false;
  let command = 'unknown';

  try {
    const parsed = parseOptions(argv);
    json = parsed.json;
    command = parsed.command ?? command;

    if (parsed.version) {
      process.stdout.write(`${await readVersion()}\n`);
      return 0;
    }
    if (parsed.help || !parsed.command) {
      process.stdout.write(`${helpText()}\n`);
      return 0;
    }

    const options = await loadConfig(parsed);
    json = options.json;

    const result = options.command === 'inspect'
      ? await inspectCommand(options, startedAt)
      : options.command === 'validate'
        ? await validateCommand(options, startedAt)
        : options.command === 'models'
          ? await modelsCommand(options, startedAt)
          : options.command === 'analyze'
            ? await analyzeCommand(options, startedAt)
            : await exportCommand(options, startedAt);

    printResult(result, json);
    return 0;
  } catch (error) {
    const cliError = toCliException(error);
    const result = failure(command, Date.now() - startedAt, cliError.code, cliError.message, cliError.details);
    printResult(result, json);
    return cliError.exitCode;
  }
}

run(process.argv.slice(2)).then((exitCode) => {
  process.exitCode = exitCode;
});

export { run, CliException };
