import { afterEach, describe, expect, it, vi } from "vitest";
import { SuccessFeedback } from "../src/audio/feedback";
import { MILK_STAGE } from "../src/core/actions";
import { createInitialState, zoneOf } from "../src/core/initialState";
import { tick } from "../src/core/tick";
import { DT } from "../src/core/tuning";
import { EMPTY_INPUT, MILK_IDS, type GameEvent, type GameState, type MilkId, type Vec2 } from "../src/core/types";
import { LEVEL } from "../src/level/layout";
import { advance } from "../src/loop";
import { toastFor } from "../src/view/hud";

afterEach(() => vi.unstubAllGlobals());

class BufferStub {
  readonly samples: Float32Array;
  constructor(length: number, readonly sampleRate: number) { this.samples = new Float32Array(length); }
  getChannelData() { return this.samples; }
  get duration() { return this.samples.length / this.sampleRate; }
}

class SourceStub {
  buffer: BufferStub | null = null;
  onended: (() => void) | null = null;
  connect = vi.fn();
  disconnect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}

class ContextStub {
  state: AudioContextState = "running";
  destination = {};
  onstatechange: (() => void) | null = null;
  sources: SourceStub[] = [];
  resume = vi.fn(async () => { this.state = "running"; });
  close = vi.fn(async () => { this.state = "closed"; });
  createBuffer = vi.fn((_channels: number, length: number, rate: number) => new BufferStub(length, rate));
  createBufferSource = vi.fn(() => {
    const source = new SourceStub();
    this.sources.push(source);
    return source;
  });
}

const press = { ...EMPTY_INPUT, interact: true };
const restore = { ...EMPTY_INPUT, restart: true };
const successKinds = ["milkCollected", "grew", "shoeKeyCollected", "shoesWorn"];
const successes = (events: readonly GameEvent[]) => events.filter(event => successKinds.includes(event.kind));
const gesture = (type: string, fields = {}) => ({ type, isTrusted: true, ...fields }) as Event;

function at(state: GameState, pos: Vec2): GameState {
  return { ...state, player: { ...state.player, pos: { ...pos }, zone: zoneOf(LEVEL, pos) } };
}

function nearMilk(id: MilkId): GameState {
  const state = createInitialState(LEVEL);
  for (const earlier of MILK_IDS.slice(0, MILK_IDS.indexOf(id))) state.milk[earlier] = "collected";
  state.player.stage = MILK_STAGE[id].needs;
  return at(state, LEVEL.nodes[id]);
}

function nearBelonging(id: "shoeKey" | "shoeLocker"): GameState {
  const state = createInitialState(LEVEL);
  state.player.stage = "adult";
  state.player.wet = "dry";
  state.player.clothing = "clothed";
  if (id === "shoeLocker") state.belongings.shoeKey = "held";
  return at(state, LEVEL.exitItems[id]);
}

function setup(initial: GameState = nearMilk("milk1")) {
  const audio = new ContextStub();
  const construct = vi.fn(function () { return audio; });
  vi.stubGlobal("AudioContext", construct);
  const feedback = new SuccessFeedback();
  feedback.reset(initial);
  return { initial, audio, construct, feedback };
}

const cases = [
  { label: "Duck's first bottle", before: () => nearMilk("milk1"), kind: "milkCollected", text: "1/2" },
  { label: "Duck growing", before: () => nearMilk("milk2"), kind: "grew", text: "子ども" },
  { label: "Child's first bottle", before: () => nearMilk("milk3"), kind: "milkCollected", text: "1/2" },
  { label: "Child growing", before: () => nearMilk("milk4"), kind: "grew", text: "大人" },
  { label: "shoe key", before: () => nearBelonging("shoeKey"), kind: "shoeKeyCollected", text: "鍵を見つけた" },
  { label: "shoes", before: () => nearBelonging("shoeLocker"), kind: "shoesWorn", text: "靴を履いた" },
];

describe("feedback from committed game events", () => {
  it.each(cases)("gives $label one sound and its existing HUD response", ({ before, kind, text }) => {
    const { initial, audio, feedback } = setup(before());
    feedback.onGesture(gesture("keydown", { key: "e" }));
    const result = tick(initial, press, LEVEL);
    const visible = feedback.consume([...result.events, ...structuredClone(result.events)], result.state);
    const cues = successes(visible);
    expect(cues.map(e => e.kind)).toEqual([kind]);
    expect(toastFor(cues[0]!)).toContain(text);
    expect(visible.some(e => e.kind === "checkpointSaved")).toBe(true);
    expect(audio.sources).toHaveLength(1);
    const source = audio.sources[0]!;
    expect(source.start).toHaveBeenCalledOnce();
    const buffer = source.buffer!;
    expect(buffer.duration).toBeLessThan(0.35);
    const peak = buffer.samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(peak).toBeGreaterThan(0.025);
    expect(peak).toBeLessThan(0.15);
    expect(Math.abs(buffer.samples[0]!)).toBe(0);
    expect(Math.abs(buffer.samples.at(-1)!)).toBe(0);
  });

  it("separates the high key and low shoes by pitch, and gives growth a longer phrase", () => {
    function measure(before: GameState) {
      const { feedback, audio } = setup(before);
      feedback.onGesture(gesture("pointerup", { pointerType: "touch" }));
      const result = tick(before, press, LEVEL);
      feedback.consume(result.events, result.state);
      const buffer = audio.sources[0]!.buffer!;
      let crossings = 0;
      for (let i = 1; i < buffer.sampleRate * 0.03; i++) {
        if (buffer.samples[i - 1]! <= 0 && buffer.samples[i]! > 0) crossings++;
      }
      return { crossings, duration: buffer.duration };
    }
    const milk = measure(nearMilk("milk1"));
    const growth = measure(nearMilk("milk2"));
    const key = measure(nearBelonging("shoeKey"));
    const shoes = measure(nearBelonging("shoeLocker"));
    expect(key.crossings).toBeGreaterThan(milk.crossings * 1.5);
    expect(shoes.crossings).toBeLessThan(milk.crossings * 0.65);
    expect(growth.duration).toBeGreaterThan(milk.duration * 2);
  });

  it("keeps distinct successes in one batch and combines the growth bottle in either event order", () => {
    const { initial, feedback, audio } = setup();
    feedback.onGesture(gesture("keydown"));
    const first = tick(initial, press, LEVEL);
    const second = tick(at(first.state, LEVEL.nodes.milk2), press, LEVEL);
    const visible = feedback.consume([...first.events, ...[...second.events].reverse()], second.state);
    expect(successes(visible).map(e => e.kind)).toEqual(["milkCollected", "grew"]);
    expect(audio.sources).toHaveLength(1);
    expect(audio.sources[0]!.buffer!.duration).toBeGreaterThan(0.35);
  });

  it("keeps refusal text and ignores repeated presses, copied batches and rebuilt views", () => {
    const wrong = nearMilk("milk2");
    wrong.milk.milk1 = "available";
    const { feedback, audio } = setup(wrong);
    feedback.onGesture(gesture("keydown"));
    const rejected = tick(wrong, press, LEVEL);
    expect(feedback.consume(rejected.events, rejected.state).some(e => e.kind === "rejected")).toBe(true);
    expect(audio.sources).toHaveLength(0);
    const first = tick(at(rejected.state, LEVEL.nodes.milk1), press, LEVEL);
    feedback.consume(first.events, first.state);
    expect(feedback.consume(structuredClone(first.events), structuredClone(first.state))).toEqual([]);
    const repeat = tick(first.state, press, LEVEL);
    expect(successes(feedback.consume([...repeat.events, ...first.events], repeat.state))).toEqual([]);
    const rebuilt = new SuccessFeedback();
    rebuilt.reset(repeat.state);
    rebuilt.onGesture(gesture("keydown"));
    const next = tick(repeat.state, EMPTY_INPUT, LEVEL);
    expect(successes(rebuilt.consume(first.events, next.state))).toEqual([]);
    expect(audio.sources).toHaveLength(1);
  });

  it("discards earlier successes when a catch-up frame ends in restore; a new game can earn them again", () => {
    const { initial, feedback, audio } = setup();
    feedback.onGesture(gesture("keydown"));
    let steps = 0;
    const mixed = advance(initial, 0, 2 * DT, () => steps++ === 0 ? press : restore, LEVEL);
    expect(mixed.events.map(e => e.kind)).toContain("milkCollected");
    expect(feedback.consume(mixed.events, mixed.state)).toEqual([{ kind: "restored", id: "duckMilkFound" }]);
    expect(audio.sources).toHaveLength(0);
    const replay = nearMilk("milk1");
    feedback.reset(replay);
    const fresh = tick(replay, press, LEVEL);
    expect(successes(feedback.consume(fresh.events, fresh.state))).toHaveLength(1);
    const loaded = tick(fresh.state, restore, LEVEL);
    expect(successes(feedback.consume(loaded.events, loaded.state))).toEqual([]);
    expect(audio.sources[0]!.disconnect).toHaveBeenCalledOnce();
    expect(audio.sources).toHaveLength(1);
  });
});

describe("browser sound lifecycle", () => {
  it.each([
    ["keydown", { key: "w" }], ["pointerdown", { pointerType: "mouse" }],
    ["pointerup", { pointerType: "touch" }], ["pointerup", { pointerType: "pen" }], ["touchend", {}],
  ] as const)("starts only inside the first activating %s gesture", (type, fields) => {
    const { feedback, audio, construct } = setup();
    for (const ignored of [
      gesture("pointerdown", { pointerType: "touch" }), gesture("pointerup", { pointerType: "mouse" }),
      gesture("keydown", { repeat: true }), gesture("keydown", { key: "Escape" }),
      gesture("keydown", { isTrusted: false }), gesture("visibilitychange"),
    ]) feedback.onGesture(ignored);
    expect(construct).not.toHaveBeenCalled();
    audio.state = "suspended";
    feedback.onGesture(gesture(type, fields));
    feedback.onGesture(gesture(type, fields));
    expect(construct).toHaveBeenCalledOnce();
    expect(audio.resume).toHaveBeenCalledOnce();
    expect(audio.sources).toHaveLength(0);
  });

  it("plays new successes after resume, without queuing sounds during a pending unlock or pause", async () => {
    const { initial, feedback, audio } = setup();
    audio.state = "suspended";
    let finish!: () => void;
    audio.resume.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
    feedback.onGesture(gesture("pointerup", { pointerType: "touch" }));
    feedback.onGesture(gesture("touchend"));
    expect(audio.resume).toHaveBeenCalledOnce();
    const first = tick(initial, press, LEVEL);
    expect(successes(feedback.consume(first.events, first.state))).toHaveLength(1);
    feedback.setPaused(true);
    audio.state = "running";
    finish();
    await Promise.resolve();
    feedback.setPaused(false);
    expect(audio.sources).toHaveLength(0);
    const growth = tick(at(first.state, LEVEL.nodes.milk2), press, LEVEL);
    feedback.consume(growth.events, growth.state);
    expect(audio.sources).toHaveLength(1);
    feedback.setPaused(true);
    expect(audio.sources[0]!.stop).toHaveBeenCalledOnce();
    expect(audio.sources[0]!.disconnect).toHaveBeenCalledOnce();
    const keyState = nearBelonging("shoeKey");
    feedback.reset(keyState);
    const key = tick(keyState, press, LEVEL);
    expect(feedback.consume(key.events, key.state)).toEqual([]);
    feedback.setPaused(false);
    expect(feedback.consume(key.events, key.state)).toEqual([]);
    expect(audio.sources).toHaveLength(1);
  });

  it("keeps the HUD when muted, stops a live sound immediately and never replays a muted success", () => {
    const { initial, feedback, audio, construct } = setup();
    feedback.setEnabled(false);
    feedback.onGesture(gesture("keydown"));
    const first = tick(initial, press, LEVEL);
    expect(successes(feedback.consume(first.events, first.state))).toHaveLength(1);
    expect(construct).not.toHaveBeenCalled();
    feedback.setEnabled(true);
    feedback.onGesture(gesture("keydown"));
    expect(feedback.consume(first.events, first.state)).toEqual([]);
    const growth = tick(at(first.state, LEVEL.nodes.milk2), press, LEVEL);
    feedback.consume(growth.events, growth.state);
    feedback.setEnabled(false);
    expect(audio.sources[0]!.stop).toHaveBeenCalledOnce();
    expect(audio.sources[0]!.disconnect).toHaveBeenCalledOnce();
    feedback.reset(initial);
    feedback.setPaused(true);
    feedback.setPaused(false);
    expect(feedback.enabled).toBe(false);
    expect(audio.sources).toHaveLength(1);
  });

  it("keeps new HUD events when Web Audio is missing or resume rejects; retry never plays past events", async () => {
    const { initial, feedback, audio, construct } = setup();
    vi.stubGlobal("AudioContext", undefined);
    feedback.onGesture(gesture("keydown"));
    const first = tick(initial, press, LEVEL);
    expect(successes(feedback.consume(first.events, first.state))).toHaveLength(1);
    vi.stubGlobal("AudioContext", construct);
    audio.state = "suspended";
    audio.resume.mockRejectedValueOnce(new Error("Audio unavailable"));
    feedback.onGesture(gesture("keydown"));
    await Promise.resolve();
    const second = tick(at(first.state, LEVEL.nodes.milk2), press, LEVEL);
    expect(successes(feedback.consume(second.events, second.state)).map(e => e.kind)).toEqual(["grew"]);
    feedback.onGesture(gesture("keydown"));
    await Promise.resolve();
    expect(audio.resume).toHaveBeenCalledTimes(2);
    expect(audio.sources).toHaveLength(0);
  });

  it("releases partial, replaced, ended and interrupted sources and closes the context once", () => {
    const { initial, feedback, audio, construct } = setup();
    feedback.onGesture(gesture("keydown"));
    const broken = new SourceStub();
    broken.start.mockImplementation(() => { throw new Error("Start failed"); });
    audio.createBufferSource.mockReturnValueOnce(broken);
    const first = tick(initial, press, LEVEL);
    expect(successes(feedback.consume(first.events, first.state))).toHaveLength(1);
    expect(broken.disconnect).toHaveBeenCalledOnce();
    const second = tick(at(first.state, LEVEL.nodes.milk2), press, LEVEL);
    feedback.consume(second.events, second.state);
    const old = audio.sources[0]!;
    const lateEnd = old.onended!;
    const third = tick(at(second.state, LEVEL.nodes.milk3), press, LEVEL);
    feedback.consume(third.events, third.state);
    const live = audio.sources[1]!;
    expect(old.disconnect).toHaveBeenCalledOnce();
    lateEnd();
    expect(live.stop).not.toHaveBeenCalled();
    live.onended!();
    expect(live.disconnect).toHaveBeenCalledOnce();
    const fourth = tick(at(third.state, LEVEL.nodes.milk4), press, LEVEL);
    feedback.consume(fourth.events, fourth.state);
    audio.state = "suspended";
    audio.onstatechange!();
    expect(audio.sources[2]!.disconnect).toHaveBeenCalledOnce();
    audio.state = "running";
    audio.onstatechange!();
    expect(audio.sources).toHaveLength(3);
    feedback.dispose();
    feedback.dispose();
    feedback.onGesture(gesture("keydown"));
    expect(construct).toHaveBeenCalledOnce();
    expect(audio.close).toHaveBeenCalledOnce();
  });
});
