import type { FrameCache } from './native/frame-cache';
import type { ModelProgress, ModelResultType } from '@shared/models/contract';

export type DesktopRequest =
  | { op: 'open-video'; input: string; cachePath: string }
  | { op: 'list' }
  | { op: 'install'; source: string; kind: 'folder' | 'zip' }
  | { op: 'download'; id: string; version: string }
  | { op: 'remove'; id: string }
  | { op: 'analyze'; input: string; type: ModelResultType | 'pipeline'; model: string; modelRoot: string; cache?: FrameCache };

export type DesktopResponse =
  | { kind: 'video-ready'; cache: FrameCache }
  | { kind: 'transfer'; progress: ModelProgress }
  | { kind: 'progress'; current: number }
  | { kind: 'result'; value: unknown }
  | { kind: 'error'; message: string };
