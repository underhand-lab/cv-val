import type { ModelProgress, ModelResultType } from '@shared/models/contract';

export type DesktopRequest =
  | { op: 'list' }
  | { op: 'install'; source: string; kind: 'folder' | 'zip' }
  | { op: 'download'; id: string; version: string }
  | { op: 'remove'; id: string }
  | { op: 'analyze'; input: string; type: ModelResultType; model: string; modelRoot: string };

export type DesktopResponse =
  | { kind: 'transfer'; progress: ModelProgress }
  | { kind: 'progress'; current: number }
  | { kind: 'result'; value: unknown }
  | { kind: 'error'; message: string };
