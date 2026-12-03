// Fixed 60 Hz stepping with an accumulator. Pure apart from the frame source.
import { isSauna } from "./sim/zones";
import { saunaVisitExpires, tick } from "./core/tick";
import { DT } from "./core/tuning";
import type { GameEvent, GameState, InputFrame } from "./core/types";
import type { Level } from "./level/layout";

export const MAX_TICKS_PER_FRAME = 5;
/** Longest real-time gap accepted for one frame (e.g. after a background tab). */
export const MAX_FRAME_SECONDS = 0.25;

export interface LoopResult {
  state: GameState;
  accumulator: number;
  events: GameEvent[];
  ticks: number;
}

/**
 * Advance the game by the elapsed real time. `takeFrame` is called once per
 * logic tick, so single presses reach exactly one tick. Leftover time beyond
 * MAX_TICKS_PER_FRAME is dropped so movement never jumps through walls.
 * A tick that restores a checkpoint ends the update and drops the remaining time.
 */
export function advance(
  state: GameState,
  accumulator: number,
  frameSeconds: number,
  takeFrame: (s: GameState) => InputFrame,
  level: Level,
): LoopResult {
  const elapsed = accumulator + Math.max(0, Number.isFinite(frameSeconds) ? frameSeconds : 0);
  const acc = Math.min(elapsed, accumulator + MAX_FRAME_SECONDS);
  const available = Math.floor(acc / DT + 1e-9);
  const due = saunaVisitExpires(state, elapsed);
  const count = Math.min(Math.max(available, due ? 1 : 0), MAX_TICKS_PER_FRAME);
  // Input was sampled at frame end. Charge the continuing visit before its
  // first action or checkpoint. Usually the accumulator keeps the fraction
  // of a tick for later. A deadline inside that fraction must fire now.
  const regularDeadline = available === 1 && saunaVisitExpires(state, DT);
  const visitSeconds = available > count || (due && !regularDeadline) ? elapsed : count * DT;
  let continuingVisit = isSauna(state.player.zone);
  let s = state;
  const events: GameEvent[] = [];
  let ticks = 0;
  while (ticks < count) {
    // An entry from outside starts its own timer on its own simulation tick.
    const seconds = continuingVisit ? (ticks === 0 ? visitSeconds : 0) : DT;
    const r = tick(s, takeFrame(s), level, seconds);
    s = r.state;
    continuingVisit &&= isSauna(s.player.zone);
    events.push(...r.events);
    ticks++;
    // Drop input sampled before a forced relocation. It belongs to the old room.
    if (r.events.some((e) => e.kind === "restored" || e.kind === "saunaRest")) {
      return { state: s, accumulator: 0, events, ticks };
    }
  }
  return { state: s, accumulator: available > count ? 0 : Math.max(0,acc-ticks*DT), events, ticks };
}
