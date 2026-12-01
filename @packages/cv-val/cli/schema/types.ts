export type CliCommand = 'inspect' | 'validate' | 'export' | 'models' | 'analyze';
export type OutputFormat = 'json' | 'csv';
export type AnalysisKind = 'unified' | 'pose' | 'ball' | 'bat';

export interface CliOptions {
  command?: CliCommand;
  input?: string;
  output?: string;
  format?: OutputFormat;
  type?: Exclude<AnalysisKind, 'unified'>;
  frames?: number;
  model?: string;
  addModel?: string;
  mock: boolean;
  modelRoot?: string;
  json: boolean;
  quiet: boolean;
  verbose: boolean;
  config?: string;
  cwd: string;
  help: boolean;
  version: boolean;
  explicit: Partial<Record<'json' | 'quiet' | 'verbose' | 'format' | 'cwd' | 'modelRoot' | 'type' | 'frames' | 'mock', boolean>>;
}

export interface CliWarning {
  code: string;
  message: string;
  details?: unknown;
}

export interface CliError {
  code: string;
  message: string;
  details?: unknown;
}

export interface CliSuccess<T = unknown> {
  ok: true;
  command: string;
  input?: string;
  outputs?: string[];
  summary?: T;
  warnings: CliWarning[];
  durationMs: number;
}

export interface CliFailure {
  ok: false;
  command: string;
  error: CliError;
  warnings: CliWarning[];
  durationMs: number;
}

export type CliResult<T = unknown> = CliSuccess<T> | CliFailure;

export interface CliConfig {
  defaults?: Partial<Pick<CliOptions, 'json' | 'quiet' | 'verbose' | 'format' | 'modelRoot'>>;
}

export interface ParsedAnalysis {
  kind: AnalysisKind;
  type: string;
  version?: string;
  header?: Record<string, unknown>;
  payload: Record<string, unknown>;
  size: number;
  jsonSize: number;
  videoCount?: number;
  warnings: CliWarning[];
}
