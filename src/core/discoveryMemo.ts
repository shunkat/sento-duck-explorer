import type { Decor, DecorKind, Level } from "../level/layout";
import { distance } from "../sim/geometry";
import { wallsFor } from "../sim/movement";
import { interactHint, segmentBlocked } from "./actions";
import type { GameState } from "./types";

export const DISCOVERIES = {
  bucket: { label: "湯おけを調べる", text: "黄色い湯おけは、ふちがくるんと丸い。" },
  norenMen: { label: "のれんを調べる", text: "紺ののれんは、三枚の布に分かれている。" },
  stone: { label: "飛び石を調べる", text: "平たい飛び石が、庭の地面から少し顔を出す。" },
} as const satisfies Partial<Record<DecorKind, { label: string; text: string }>>;

export type DiscoveryId = keyof typeof DISCOVERIES;
type MemoState = GameState & { discoveries?: DiscoveryId[] };
const ids = Object.keys(DISCOVERIES) as DiscoveryId[];
const INSPECT_REACH = 1; // metres on the ground plane, as for the other E actions

/** One particular object per note: the westernmost basin, men's curtain and northernmost stone. */
function landmark(level: Level, id: DiscoveryId): Decor | undefined {
  const edge = id === "bucket" ? "minX" : "minZ";
  let first: Decor | undefined;
  for (const item of level.decor) {
    if (item.kind === id && (!first || item.box[edge] < first.box[edge])) first = item;
  }
  return first;
}

function discoveryInReach(s: GameState, level: Level): DiscoveryId | null {
  if (s.outcome.kind !== "playing") return null;
  for (const id of ids) {
    const item = landmark(level, id);
    if (!item) continue;
    const b = item.box;
    const at = { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 };
    if (distance(s.player.pos, at) > INSPECT_REACH) continue;
    if (segmentBlocked(s.player.pos, at, wallsFor(level, s.doors))) continue;
    // This includes actions that explain an unmet prerequisite.
    return interactHint(s, level) === null ? id : null;
  }
  return null;
}

/** A nearby, unread note may use the existing contextual control. */
export function discoveryHint(s: MemoState, level: Level): string | null {
  const id = discoveryInReach(s, level);
  return id && !s.discoveries?.includes(id) ? DISCOVERIES[id].label : null;
}

/** Mutates only the tick draft. A known object consumes the press quietly. */
export function inspectDiscovery(s: MemoState, level: Level): { id: DiscoveryId; added: boolean } | null {
  const id = discoveryInReach(s, level);
  if (!id) return null;
  const found = s.discoveries ??= [];
  if (found.includes(id)) return { id, added: false };
  found.push(id);
  return { id, added: true };
}
