// Discrete E actions for the one player (growth and exit, 2026-11-21). Each
// function mutates a draft state (already cloned by tick) and appends events.
// Rejected actions leave the draft unchanged.
import type { Level } from "../level/layout";
import { bathFooting } from "../sim/bathing";
import { CHARACTER_RADIUS } from "../level/layout";
import { circleOverlapsBox, distance, type AABB } from "../sim/geometry";
import { wallsFor } from "../sim/movement";
import { zoneAtOr } from "../sim/zones";
import { CHARACTER_NAME, MILK_NAME, MSG } from "./text";
import { REACH, WIPE_TICKS } from "./tuning";
import { MILK_IDS, type GameEvent, type GameState, type HighDoorId, type MilkId, type Stage, type Vec2, type ViolationId } from "./types";

const doorCenter = (level: Level, id: string) => {
  const d = level.doors.find((x) => x.id === id)!;
  return { x: (d.box.minX + d.box.maxX) / 2, z: (d.box.minZ + d.box.maxZ) / 2 };
};

/** Doors whose bath side is a drying spot (the exits that need a dry body: F2, F5). */
export const DRYING_DOORS = ["bath_changing", "bath_sauna"] as const;

/** Stage each bottle needs, and the stage it grows into. */
export const MILK_STAGE: Record<MilkId, { needs: Stage; grows: Stage }> = {
  milk1: { needs: "duck", grows: "child" },
  milk2: { needs: "duck", grows: "child" },
  milk3: { needs: "child", grows: "adult" },
  milk4: { needs: "child", grows: "adult" },
};

export const isHuman = (s: GameState): boolean => s.player.stage !== "duck";

/**
 * A wet human may dry itself here: on the bath floor (not in the tub, not
 * already through the door) within REACH.dryAtExit of a drying door.
 */
export function atDryingSpot(s: GameState, level: Level): boolean {
  const p = s.player;
  if (!isHuman(s) || p.zone !== "bath" || bathFooting(level, p.pos).depth > 0) return false;
  return DRYING_DOORS.some((d) => distance(p.pos, doorCenter(level, d)) <= REACH.dryAtExit);
}

/** True if the straight segment a→b passes through the inside of any box (walls, fixtures, closed doors). */
export function segmentBlocked(a: Vec2, b: Vec2, boxes: readonly AABB[]): boolean {
  const n = Math.max(1, Math.ceil(distance(a, b) / 0.02));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    if (boxes.some((w) => x > w.minX && x < w.maxX && z > w.minZ && z < w.maxZ)) return true;
  }
  return false;
}

/** The available bottle within reach with a clear line, if any (whatever the stage). */
export function milkInReach(s: GameState, level: Level): MilkId | null {
  const walls = wallsFor(level, s.doors);
  for (const id of MILK_IDS) {
    if (s.milk[id] !== "available") continue;
    const at = level.nodes[id];
    if (distance(s.player.pos, at) > REACH.milk) continue;
    if (segmentBlocked(s.player.pos, at, walls)) continue;
    return id;
  }
  return null;
}

/** Number already drunk for this growth stage (two completes it). */
export function milkCountForStage(s: GameState, stage: Stage = s.player.stage): number {
  return MILK_IDS.filter((id) => MILK_STAGE[id].needs === stage && s.milk[id] === "collected").length;
}

/** The fixed order keeps growth outside the passages the larger body cannot leave. */
export function milkBlockedReason(s: GameState, id: MilkId): string | null {
  if (MILK_STAGE[id].needs !== s.player.stage) return MSG.milkWrongStage(MILK_STAGE[id].needs);
  const missing = MILK_IDS.slice(0, MILK_IDS.indexOf(id)).find((m) => s.milk[m] !== "collected");
  return missing ? `先に${MILK_NAME[missing]}を飲もう` : null;
}

function exitItemInReach(s: GameState, level: Level, id: "shoeKey" | "shoeLocker"): boolean {
  const at = level.exitItems[id];
  return distance(s.player.pos, at) <= (id === "shoeKey" ? REACH.shoeKey : REACH.shoes)
    && !segmentBlocked(s.player.pos, at, wallsFor(level, s.doors));
}

function shoesBlockedReason(s: GameState): string | null {
  if (s.player.stage !== "adult") return "大人になってから、自分の靴を取り出そう";
  if (s.belongings.shoeKey === "garden") return "庭の池のほとりで、自分の下足箱の鍵を取ろう";
  if (s.player.wet === "wet") return "先に浴室の出口で体を拭こう";
  if (s.player.clothing !== "clothed") return "先に更衣室のロッカーで服を着よう";
  return null;
}

function doorBlockedReason(s: GameState, id: HighDoorId): string | null {
  if (s.player.stage !== "adult") return MSG.handleTooHigh;
  if (id === "frontExit" && s.belongings.shoes !== "worn") return s.belongings.shoeKey === "garden"
    ? "庭の池のほとりで下足箱の鍵を取り、玄関で靴を履こう"
    : "玄関の下足箱で自分の靴を履こう";
  return null;
}

/** Talk in person; the adult may hear through the gate they are about to open. */
export function guardianInReach(s: GameState, level: Level): boolean {
  if (s.player.stage !== "child" || s.guardian.escortRequested) return false;
  if (distance(s.player.pos, s.guardian.pos) > REACH.guardian) return false;
  const gate = level.highDoors.kidsGate;
  const acrossGate = distance(s.player.pos, gate.handle) <= REACH.handle
    && distance(s.guardian.pos, level.guardianPath[3]!) < 0.15;
  const walls = wallsFor(level, s.doors).filter((wall) => !acrossGate || wall !== gate.blocker);
  return !segmentBlocked(s.player.pos, s.guardian.pos, walls);
}

/** The closed high door whose handle is within reach, if any. */
export function highDoorInReach(s: GameState, level: Level): HighDoorId | null {
  const walls = wallsFor(level, s.doors);
  for (const id of ["kidsGate", "frontExit"] as const) {
    if (s.doors[id] !== "closed") continue;
    const handle = level.highDoors[id].handle;
    if (distance(s.player.pos, handle) > REACH.handle) continue;
    // The door's own closed panel never hides its handle; any other wall does.
    const own = level.highDoors[id].blocker;
    if (segmentBlocked(s.player.pos, handle, walls.filter((w) => w !== own))) continue;
    return id;
  }
  return null;
}

type Ctx = { s: GameState; level: Level; events: GameEvent[]; pending: ViolationId[]; grew: boolean };

/**
 * Drink `milk`; grow atomically after the second bottle for this stage:
 * position kept when the new collider fits (else the bottle's safe spot),
 * velocity reset, stage state rules applied.
 */
function grow(c: Ctx, milk: MilkId): void {
  const { s, level } = c;
  const p = s.player;
  const from = p.stage;
  const to = MILK_STAGE[milk].grows;
  s.milk[milk] = "collected";
  const collected = milkCountForStage(s, from);
  c.events.push({ kind: "milkCollected", milk, collected, required: 2 });
  if (collected < 2) return;
  p.stage = to;
  const r = CHARACTER_RADIUS[to];
  const walls = wallsFor(level, s.doors);
  if (walls.some((w) => circleOverlapsBox(p.pos, r, w))) p.pos = { ...level.growthSpots[milk] };
  p.vel = { x: 0, z: 0 };
  p.zone = zoneAtOr(level, p.pos, p.zone);
  if (from === "duck") {
    // Duck → Child: the defined bathing state (provisional: towel on the head).
    p.wet = "wet";
    p.clothing = "unclothed";
    p.towel = "head";
  }
  c.grew = true;
  c.events.push({ kind: "grew", milk, from, to });
}

/** One interactable action, chosen by priority. */
interface Candidate {
  /** Short Japanese label for the HUD hint ("E: ..."). */
  label: (c: Ctx) => string;
  applies: (c: Ctx) => boolean;
  /** False keeps an explanatory target but prevents advertising a successful action. */
  available?: (c: Ctx) => boolean;
  run: (c: Ctx) => void;
}

/**
 * The E action: milk, guardian request, drying, clothing, personal belongings, high door. The
 * hint, the on-screen target and the action all read this one list. The
 * towel is deliberately not here (explicit `toggleTowel` input instead).
 */
const CANDIDATES: Candidate[] = [
  {
    // 1. Drink a milk bottle (right stage) or be told which stage it needs.
    label: ({ s, level }) => {
      const m = milkInReach(s, level)!;
      return milkBlockedReason(s, m)
        ?? `牛乳びんを飲む（${milkCountForStage(s) + 1}/2本${milkCountForStage(s) === 1 ? `・${CHARACTER_NAME[MILK_STAGE[m].grows]}に育つ` : ""}）`;
    },
    applies: ({ s, level }) => milkInReach(s, level) !== null,
    available: ({ s, level }) => milkBlockedReason(s, milkInReach(s, level)!) === null,
    run: (c) => {
      const m = milkInReach(c.s, c.level)!;
      const reason = milkBlockedReason(c.s, m);
      if (reason) {
        c.events.push({ kind: "rejected", reason });
        return;
      }
      grow(c, m);
    },
  },
  {
    label: () => "見守りの大人にサウナへの付き添いをお願いする",
    applies: ({ s, level }) => guardianInReach(s, level),
    run: ({ s, events }) => {
      s.guardian.escortRequested = true;
      s.doors.kidsGate = "open";
      events.push({ kind: "guardianJoined" }, { kind: "prompt", text: MSG.guardianAsked });
    },
  },
  {
    // 2. Dry self at the bath-side exit (wet human only). The towel ends on the head.
    label: () => "タオルで体を拭く",
    applies: ({ s, level }) => s.player.wet === "wet" && atDryingSpot(s, level),
    run: ({ s }) => {
      s.wipeTicks = WIPE_TICKS;
      s.player.wet = "dry";
      s.player.towel = "head";
    },
  },
  {
    // 3. Dress / undress at the locker. Never touches WetState.
    label: ({ s }) => (s.player.clothing === "clothed" ? "服を脱ぐ" : "服を着る"),
    applies: ({ s, level }) => isHuman(s) && s.player.zone === "changing" && distance(s.player.pos, level.locker) <= REACH.locker,
    run: ({ s }) => {
      s.player.clothing = s.player.clothing === "clothed" ? "unclothed" : "clothed";
    },
  },
  {
    label: ({ s }) => s.player.stage === "adult" ? "自分の下足箱の鍵を取る" : "掛け金が高くて届かない。大人になってから取ろう",
    applies: ({ s, level }) => s.belongings.shoeKey === "garden" && exitItemInReach(s, level, "shoeKey"),
    available: ({ s }) => s.player.stage === "adult",
    run: ({ s, events }) => {
      if (s.player.stage !== "adult") { events.push({ kind: "rejected", reason: "掛け金が高くて届かない。大人になってから取ろう" }); return; }
      s.belongings.shoeKey = "held";
      events.push({ kind: "shoeKeyCollected" });
    },
  },
  {
    label: ({ s }) => shoesBlockedReason(s) ?? "鍵で下足箱を開け、自分の靴を履く",
    applies: ({ s, level }) => s.belongings.shoes === "locker" && exitItemInReach(s, level, "shoeLocker"),
    available: ({ s }) => shoesBlockedReason(s) === null,
    run: ({ s, events }) => {
      const reason = shoesBlockedReason(s);
      if (reason) { events.push({ kind: "rejected", reason }); return; }
      s.belongings.shoeKey = "used";
      s.belongings.shoes = "worn";
      events.push({ kind: "shoesWorn" });
    },
  },
  {
    // 4. Open a door with a high handle: Adult only; smaller stages get a hint.
    label: ({ s, level }) => {
      const d = highDoorInReach(s, level)!;
      const reason = doorBlockedReason(s, d);
      if (reason) return reason;
      return d === "frontExit" ? "玄関の戸を開ける" : "高い掛け金を外して戸を開ける";
    },
    applies: ({ s, level }) => highDoorInReach(s, level) !== null,
    available: ({ s, level }) => doorBlockedReason(s, highDoorInReach(s, level)!) === null,
    run: ({ s, level, events }) => {
      const d = highDoorInReach(s, level)!;
      const reason = doorBlockedReason(s, d);
      if (reason) {
        events.push({ kind: "rejected", reason });
        return;
      }
      s.doors[d] = "open";
      events.push({ kind: "doorOpened", id: d });
    },
  },
];

/** The `interact` input: run the first applicable candidate. Without one nothing else happens. */
export function interact(c: Ctx): void {
  const cand = CANDIDATES.find((x) => x.applies(c));
  if (cand) cand.run(c);
  else c.events.push({ kind: "rejected", reason: MSG.nothingHere });
}

/** Label of the action `interact` would run now, for the HUD (no side effects). */
export function interactHint(s: GameState, level: Level): string | null {
  if (s.outcome.kind !== "playing") return null;
  const c: Ctx = { s, level, events: [], pending: [], grew: false };
  const cand = CANDIDATES.find((x) => x.applies(c));
  return cand ? cand.label(c) : null;
}

/** What E would act on right now: identity, label and where it is (for outline and prompt). */
export interface InteractTarget {
  kind: "milk" | "guardian" | "dry" | "clothing" | "shoeKey" | "shoes" | "highDoor";
  /** False means E explains a prerequisite rather than performing the action. */
  available?: boolean;
  /** Stable identity: changes when the target changes. */
  id: string;
  label: string;
  /** Ground position of the target and the height of its prompt above the floor (m). */
  pos: Vec2;
  y: number;
}
const CANDIDATE_KIND = ["milk", "guardian", "dry", "clothing", "shoeKey", "shoes", "highDoor"] as const;
/**
 * The immediate E target, chosen by the same list as `interact`.
 * Blocked targets remain identifiable with an explanatory label and available=false.
 */
export function interactTarget(s: GameState, level: Level): InteractTarget | null {
  if (s.outcome.kind !== "playing") return null;
  const c: Ctx = { s, level, events: [], pending: [], grew: false };
  const i = CANDIDATES.findIndex((x) => x.applies(c));
  const cand = CANDIDATES[i];
  if (!cand) return null;
  const available = !cand.available || cand.available(c);
  const kind = CANDIDATE_KIND[i]!;
  const label = cand.label(c);
  if (kind === "milk") {
    const m = milkInReach(s, level)!;
    return { kind, id: m, label, available, pos: { ...level.nodes[m] }, y: 0.6 };
  }
  if (kind === "guardian") return { kind, id: "guardian", label, pos: { ...s.guardian.pos }, y: 1.6 };
  if (kind === "highDoor") {
    const d = highDoorInReach(s, level)!;
    return { kind, id: d, label, available, pos: towardPlayer(level.highDoors[d].handle, s.player.pos), y: level.highDoors[d].handleY };
  }
  if (kind === "shoeKey") return { kind, id: "shoeKey", label, available, pos: { ...level.exitItems.shoeKey }, y: 1.5 };
  if (kind === "shoes") return { kind, id: "shoes", label, available, pos: { ...level.exitItems.shoeLocker }, y: 1.0 };
  if (kind === "clothing") return { kind, id: "locker", label, pos: { ...level.locker }, y: 1.2 };
  const door = DRYING_DOORS.map((id) => ({ id, at: doorCenter(level, id) })).sort(
    (a, b) => distance(s.player.pos, a.at) - distance(s.player.pos, b.at))[0]!;
  return { kind, id: door.id, label, pos: towardPlayer(door.at, s.player.pos), y: 1.2 };
}
/** Door text sits on the side of the door the player stands on, so it is not drawn inside the panel. */
const DOOR_TEXT_OFFSET = 0.3;
function towardPlayer(at: Vec2, player: Vec2): Vec2 {
  const d = distance(at, player);
  if (d < 1e-6) return { ...at };
  const k = Math.min(DOOR_TEXT_OFFSET, d) / d;
  return { x: at.x + (player.x - at.x) * k, z: at.z + (player.z - at.z) * k };
}
export type { Ctx };
