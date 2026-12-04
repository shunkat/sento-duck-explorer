import type { CoreState, GameEvent, MilkId } from "../core/types";
import { SoundSettings } from "./settings";

type SuccessKind = "milkCollected" | "grew" | "shoeKeyCollected" | "shoesWorn";
type SuccessEvent = Extract<GameEvent, { kind: SuccessKind }>;
type Progress = Pick<CoreState, "tickCount" | "milk" | "belongings">;
type Note = readonly [fromHz: number, toHz: number, milliseconds: number];

// Original scores and synthesis for this game. The code and generated sounds
// may be used, modified and redistributed under the project's MIT license (LICENSE).
// Each note mixes a sine with its third harmonic under a short attack and decay.
const SOUNDS: Record<SuccessKind, { level: number; harmonic: number; notes: Note[] }> = {
  milkCollected: { level: 0.10, harmonic: 0.08, notes: [[640, 785, 100]] },
  grew: { level: 0.12, harmonic: 0.12, notes: [[330, 349, 70], [440, 466, 75], [587, 659, 130]] },
  shoeKeyCollected: { level: 0.075, harmonic: 0.32, notes: [[1460, 1240, 40], [1820, 1560, 75]] },
  shoesWorn: { level: 0.13, harmonic: 0.24, notes: [[285, 165, 65], [235, 148, 90]] },
};

function synthesize(context: AudioContext, kinds: readonly SuccessKind[]): AudioBuffer {
  const notes = kinds.flatMap(kind => {
    const sound = SOUNDS[kind];
    return sound.notes.map(([fromHz, toHz, ms]) => ({ fromHz, toHz, ms, level: sound.level, harmonic: sound.harmonic }));
  });
  const gapMs = 12;
  const samplesPerMs = 24;
  const sampleRate = samplesPerMs * 1000;
  const lengthMs = notes.reduce((sum, note) => sum + note.ms, 0) + gapMs * (notes.length - 1);
  const buffer = context.createBuffer(1, lengthMs * samplesPerMs, sampleRate);
  const samples = buffer.getChannelData(0);
  let offset = 0;
  for (const note of notes) {
    const length = note.ms * samplesPerMs;
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / (length - 1);
      const envelope = Math.min(1, i / (4 * samplesPerMs)) * (1 - t) ** 2;
      const wave = (1 - note.harmonic) * Math.sin(phase) + note.harmonic * Math.sin(3 * phase);
      samples[offset + i] = note.level * envelope * wave;
      phase += 2 * Math.PI * (note.fromHz + (note.toHz - note.fromHz) * t) / sampleRate;
    }
    offset += length + gapMs * samplesPerMs;
  }
  return buffer;
}

function isSuccess(event: GameEvent): event is SuccessEvent {
  return event.kind === "milkCollected" || event.kind === "grew" ||
    event.kind === "shoeKeyCollected" || event.kind === "shoesWorn";
}

function newlyAchieved(event: SuccessEvent, before: Progress, after: Progress): boolean {
  if ("milk" in event) return before.milk[event.milk] === "available" && after.milk[event.milk] === "collected";
  if (event.kind === "shoeKeyCollected") return before.belongings.shoeKey === "garden" && after.belongings.shoeKey !== "garden";
  return before.belongings.shoes === "locker" && after.belongings.shoes === "worn";
}

/** Presentation only. Feed each committed simulation batch here, outside rendering. */
export class SuccessFeedback {
  private previous?: Progress;
  private context?: AudioContext;
  private resuming?: AudioContext;
  private voice?: AudioBufferSourceNode;
  private paused = false;
  private disposed = false;

  constructor(private readonly settings = new SoundSettings()) {}

  get enabled(): boolean { return this.settings.enabled; }

  setEnabled(enabled: boolean): void {
    this.settings.setEnabled(enabled);
    if (!enabled) this.stopVoice();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.stopVoice();
  }

  /** Seed with the current immutable core state on initial load, new game or reconstruction. */
  reset(state: Progress): void {
    this.previous = state;
    this.stopVoice();
  }

  /** Register in capture on keydown, pointerdown, pointerup and touchend. */
  readonly onGesture = (event: Event): void => {
    if (!event.isTrusted || !this.enabled || this.disposed) return;
    if (event.type === "keydown") {
      const key = event as KeyboardEvent;
      if (key.repeat || key.key === "Escape" || key.metaKey || key.ctrlKey || key.altKey) return;
    } else if (event.type === "pointerdown" || event.type === "pointerup") {
      const mouse = (event as PointerEvent).pointerType === "mouse";
      if (mouse !== (event.type === "pointerdown")) return;
    } else if (event.type !== "touchend") return;

    try {
      if (!this.context || this.context.state === "closed") {
        this.stopVoice();
        if (this.context) this.context.onstatechange = null;
        const context = new AudioContext();
        this.context = context;
        context.onstatechange = () => {
          if (this.context === context && context.state !== "running") this.stopVoice();
        };
      }
      const context = this.context;
      if (context.state !== "running" && this.resuming !== context) {
        const resume = context.resume();
        this.resuming = context;
        const settled = () => { if (this.resuming === context) this.resuming = undefined; };
        void resume.then(settled, settled);
      }
    } catch { /* A later gesture can retry. The HUD still works. */ }
  };

  /** Pass the returned batch once to the existing HUD and growth pose. */
  consume(events: readonly GameEvent[], state: Progress): readonly GameEvent[] {
    if (this.disposed) return [];
    const before = this.previous;
    if (!before) {
      this.reset(state);
      return [];
    }
    if (state.tickCount <= before.tickCount) return [];
    this.previous = state;
    if (!events.length) return events;
    const restored = events.find(event => event.kind === "restored");
    if (restored) {
      this.stopVoice();
      return [restored]; // The loop ends the batch here. Earlier ticks belong to the old position.
    }
    if (this.paused) return [];
    const seen = new Set<MilkId | "shoeKeyCollected" | "shoesWorn">();
    const sounds: SuccessKind[] = [];
    const visible = events.filter(event => {
      if (!isSuccess(event)) return true;
      if (event.kind === "milkCollected" && (event.collected !== 1 ||
        events.some(other => other.kind === "grew" && other.milk === event.milk))) return false;
      const id = "milk" in event ? event.milk : event.kind;
      if (seen.has(id) || !newlyAchieved(event, before, state)) return false;
      seen.add(id);
      sounds.push(event.kind);
      return true;
    });
    if (sounds.length) this.play(sounds);
    return visible;
  }

  private play(sounds: readonly SuccessKind[]): void {
    const context = this.context;
    if (!this.enabled || !context || context.state !== "running" || this.resuming === context) return;
    this.stopVoice();
    try {
      const buffer = synthesize(context, sounds);
      const source = context.createBufferSource();
      this.voice = source;
      source.buffer = buffer;
      source.onended = () => { if (this.voice === source) this.stopVoice(); };
      source.connect(context.destination);
      source.start();
    } catch { this.stopVoice(); }
  }

  private stopVoice(): void {
    const source = this.voice;
    if (!source) return;
    this.voice = undefined;
    source.onended = null;
    try { source.disconnect(); } catch { /* The output may already be unavailable. */ }
    try { source.stop(); } catch { /* A partially initialized source might never have started. */ }
  }

  /** Permanent application teardown. A temporary page leave uses setPaused instead. */
  dispose(): void {
    this.disposed = true;
    this.stopVoice();
    const context = this.context;
    this.previous = undefined;
    this.context = undefined;
    this.resuming = undefined;
    if (context) {
      context.onstatechange = null;
      if (context.state !== "closed") void context.close().catch(() => {});
    }
  }
}

// Shared by the small bootstrap gesture listener and the later game/HUD module.
export const successFeedback = new SuccessFeedback();
