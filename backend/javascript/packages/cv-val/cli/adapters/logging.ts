export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  debug(message: string): void;
}

export interface ProgressReporter {
  step(message: string): void;
  done(message: string): void;
  meter(current: number, total: number | undefined, message: string): void;
}

export class CliLogger implements Logger {
  constructor(private quiet: boolean, private verbose: boolean) {}

  info(message: string): void {
    if (!this.quiet) process.stderr.write(`${message}\n`);
  }

  warn(message: string): void {
    if (!this.quiet) process.stderr.write(`WARN: ${message}\n`);
  }

  error(message: string): void {
    process.stderr.write(`ERROR: ${message}\n`);
  }

  debug(message: string): void {
    if (this.verbose && !this.quiet) process.stderr.write(`DEBUG: ${message}\n`);
  }
}

export class CliProgressReporter implements ProgressReporter {
  constructor(private logger: Logger, private quiet = false) {}

  step(message: string): void {
    this.logger.debug(message);
  }

  done(message: string): void {
    this.logger.debug(message);
  }

  meter(current: number, total: number | undefined, message: string): void {
    if (this.quiet) return;
    const width = 24;
    const ratio = total && total > 0 ? Math.min(current / total, 1) : 0;
    const filled = total ? Math.round(width * ratio) : current % (width + 1);
    const shownFilled = total ? filled : current % (width + 1);
    const shownEmpty = total ? width - filled : width - shownFilled;
    process.stderr.write(`\r${message} [${'#'.repeat(shownFilled)}${'-'.repeat(shownEmpty)}] ${current}${total ? `/${total}` : ' frames'}`);
    if (total && current >= total) process.stderr.write('\n');
  }
}
