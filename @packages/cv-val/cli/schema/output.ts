import { CliFailure, CliResult, CliSuccess, CliWarning } from './types';

export function success<T>(
  command: string,
  durationMs: number,
  payload: Omit<CliSuccess<T>, 'ok' | 'command' | 'durationMs' | 'warnings'> & { warnings?: CliWarning[] },
): CliSuccess<T> {
  return {
    ok: true,
    command,
    warnings: payload.warnings ?? [],
    durationMs,
    ...payload,
  };
}

export function failure(
  command: string,
  durationMs: number,
  code: string,
  message: string,
  details?: unknown,
  warnings: CliWarning[] = [],
): CliFailure {
  return {
    ok: false,
    command,
    error: { code, message, details },
    warnings,
    durationMs,
  };
}

export function printResult(result: CliResult, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }

  if (!result.ok) {
    process.stderr.write(`${result.error.code}: ${result.error.message}\n`);
    return;
  }

  process.stdout.write(`${result.command} completed in ${result.durationMs}ms\n`);
  if (result.summary) process.stdout.write(`${JSON.stringify(result.summary, null, 2)}\n`);
}
