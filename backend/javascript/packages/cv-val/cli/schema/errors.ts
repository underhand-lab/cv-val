export class CliException extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: unknown,
    public exitCode = 1,
  ) {
    super(message);
  }
}

export function toCliException(error: unknown): CliException {
  if (error instanceof CliException) return error;
  if (error instanceof Error) return new CliException('UNEXPECTED_ERROR', error.message);
  return new CliException('UNEXPECTED_ERROR', String(error));
}
