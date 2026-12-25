interface Lease { release(): void }

export interface FramePlayerOptions {
  index: number;
  /** Video frames per second of real time, including the playback speed. */
  rate: number;
  frameCount(): number;
  /** More frames may still be added after the last one. */
  growing(): boolean;
  acquire(index: number, signal: AbortSignal): Promise<Lease | undefined>;
  show(index: number): void;
  ended(): void;
}

interface Slot { index: number; ready: boolean; lease?: Lease; controller: AbortController }

const ahead = 4;
/** Above this rate frames are skipped evenly instead of being loaded and never seen. */
const maxShownPerSecond = 61;

/** Loads frames ahead of time and shows only loaded ones, skipping frames to keep the playback speed. */
export class FramePlayer {
  private readonly step: number;
  private slots: Slot[] = [];
  private held?: Lease;
  private shown: number;
  private requested: number;
  private recent: number[];
  private origin?: { time: number; index: number };

  constructor(private readonly options: FramePlayerOptions) {
    this.step = Math.max(1, Math.ceil(options.rate / maxShownPerSecond));
    this.shown = this.requested = options.index;
    this.recent = [options.index];
  }

  /** Call once per display refresh with its timestamp in milliseconds. */
  tick(now: number) {
    const last = this.options.frameCount() - 1;
    if (this.shown >= last) {
      this.origin = undefined;
      if (!this.options.growing()) this.options.ended();
      return;
    }
    // The clock starts with the first loaded frame, so a slow start does not skip frames.
    if (!this.origin && this.slots.some(slot => slot.ready)) this.origin = { time: now, index: this.shown };
    // Half a frame of tolerance absorbs display refresh jitter.
    const due = this.origin
      ? this.origin.index + Math.floor((now - this.origin.time) * this.options.rate / 1000 + 0.5) : this.shown;
    const next = this.slots.findLast(slot => slot.ready && slot.index <= due);
    if (next) this.present(next);
    while (this.slots.length < ahead && this.requested < last) {
      this.request(Math.min(last, Math.max(this.requested + this.step, due + 1)));
    }
  }

  /** Reports the frame on screen; continues from there when something else moved it. */
  moved(index: number) {
    if (this.recent.includes(index)) return;
    this.clear();
    this.shown = this.requested = index;
    this.recent = [index];
    this.origin = undefined;
  }

  stop() { this.clear(); }

  private present(next: Slot) {
    const position = this.slots.indexOf(next);
    for (const slot of this.slots.splice(0, position + 1)) if (slot !== next) this.drop(slot);
    const previous = this.held;
    this.held = next.lease;
    this.shown = next.index;
    this.recent = [...this.recent.slice(-15), next.index];
    this.options.show(next.index);
    previous?.release();
  }

  private request(index: number) {
    const slot: Slot = { index, ready: false, controller: new AbortController() };
    this.requested = index;
    this.slots.push(slot);
    this.options.acquire(index, slot.controller.signal).then(lease => {
      if (slot.controller.signal.aborted) lease?.release();
      else slot.lease = lease;
    }).catch(() => { /* An unreadable frame still takes its turn, so playback goes on. */ })
      .finally(() => { slot.ready = true; });
  }

  private drop(slot: Slot) {
    slot.controller.abort();
    slot.lease?.release();
  }

  private clear() {
    for (const slot of this.slots.splice(0)) this.drop(slot);
    this.held?.release();
    this.held = undefined;
  }
}
