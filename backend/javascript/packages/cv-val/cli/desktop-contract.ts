import type { FrameCache } from './native/frame-cache';
import type { ModelProgress } from '../../../models/shared/contract';

export type DesktopRequest =
  | { op: 'save-video'; input: string; cachePath: string; maxBytes: number; sourceSha256: string }
  | { op: 'open-video'; input: string; cachePath: string }
  | { op: 'list' }
  | { op: 'install'; source: string; kind: 'folder' | 'zip' }
  | { op: 'download'; id: string; version: string }
  | { op: 'remove'; id: string }
  | { op: 'analyze'; input: string; type: 'pipeline'; model: string; modelRoot: string; cache?: FrameCache };

export type DesktopResponse =
  | { kind: 'video-ready'; cache: FrameCache }
  | { kind: 'transfer'; progress: ModelProgress }
  | { kind: 'progress'; current: number }
  | { kind: 'result'; value: unknown }
  | { kind: 'error'; message: string };
