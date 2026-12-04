import type { Vec2 } from "../core/types";
import type { Level } from "../level/layout";
import { shoreOf, inAny } from "./waterRegion";
import { box, containsPoint } from "./geometry";
import { saunaFloor } from "../level/sauna";

export const MAIN_BATH_DEPTH = .23;
const MAIN_SURFACE = .032;
export const BATH_SLOPE = .35;
export const PLUNGE_BOTTOM = .095;
export const PLUNGE_RIM = .60;
export const PLUNGE_WATER = .565; // center of the 2 cm water mesh
const PLUNGE_SURFACE = PLUNGE_WATER + .01;

const unit = (v: number) => Math.max(0, Math.min(1, v));

/** A narrow tiled ramp on the south rim leads down into the existing hollow vessel. */
function makeAccess(level: Level) {
  const b = level.fixtures.find(f => f.kind === "plunge")!.box;
  const center = (b.minX + b.maxX) / 2;
  const left = center - .52, right = center + .52;
  return { basin: b, left, right, innerLip: b.maxZ - .14, outerLip: b.maxZ + .02, outside: b.maxZ + .65, inside: b.maxZ - .64,
    rims: [box(b.minX, b.minZ, b.maxX, b.minZ + .12),
      box(b.minX, b.minZ, b.minX + .12, b.maxZ), box(b.maxX - .12, b.minZ, b.maxX, b.maxZ),
      box(b.minX, b.maxZ - .12, left, b.maxZ), box(right, b.maxZ - .12, b.maxX, b.maxZ),
      box(left-.04,b.maxZ-.64,left,b.maxZ+.65), box(right,b.maxZ-.64,right+.04,b.maxZ+.65)] };
}

const accessByLevel = new WeakMap<Level, ReturnType<typeof makeAccess>>();
export function plungeAccess(level: Level) {
  let access = accessByLevel.get(level);
  if (!access) { access = makeAccess(level); accessByLevel.set(level, access); }
  return access;
}

export function bathFooting(level: Level, p: Vec2): { ground: number; depth: number; cold: boolean; grade: number } {
  const sauna = saunaFloor(p);
  if (sauna) return { ...sauna, depth: 0, cold: false };
  if (inAny(level.duckWater,p)) {
    // Use the outside edge of the connected basin, including the play pool and
    // tunnel. The joint between water rectangles has no dry ridge.
    let edgeSquared = BATH_SLOPE ** 2;
    for (const bank of shoreOf(level.duckWater)) {
      const dx = Math.max(bank.minX-p.x, 0, p.x-bank.maxX);
      const dz = Math.max(bank.minZ-p.z, 0, p.z-bank.maxZ);
      edgeSquared = Math.min(edgeSquared, dx*dx + dz*dz);
    }
    const edge = Math.sqrt(edgeSquared);
    const depth = MAIN_BATH_DEPTH * unit(edge / BATH_SLOPE);
    return { ground: -depth, depth: depth + MAIN_SURFACE*unit(edge/.08), cold: false,
      grade: edge < BATH_SLOPE ? MAIN_BATH_DEPTH/BATH_SLOPE : 0 };
  }
  const a = plungeAccess(level);
  if (p.x >= a.left && p.x <= a.right && p.z >= a.inside && p.z <= a.outside) {
    const ground = p.z < a.innerLip
      ? PLUNGE_BOTTOM + (PLUNGE_RIM - PLUNGE_BOTTOM) * (p.z - a.inside) / (a.innerLip - a.inside)
      : PLUNGE_RIM * unit((a.outside - p.z) / (a.outside - a.outerLip));
    const depth = p.z < a.innerLip ? Math.max(0, PLUNGE_SURFACE - ground) : 0;
    const grade = p.z < a.innerLip ? (PLUNGE_RIM-PLUNGE_BOTTOM)/(a.innerLip-a.inside)
      : p.z > a.outerLip ? PLUNGE_RIM/(a.outside-a.outerLip) : 0;
    return { ground, depth, cold: depth >= .2, grade };
  }
  const inside = containsPoint(a.basin, p);
  return inside ? { ground: PLUNGE_BOTTOM, depth: PLUNGE_SURFACE - PLUNGE_BOTTOM, cold: true, grade: 0 }
    : { ground: 0, depth: 0, cold: false, grade: 0 };
}
