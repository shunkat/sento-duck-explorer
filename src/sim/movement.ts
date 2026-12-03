import { seatedFronts, VISITOR_BODIES } from "../level/visitors";
import { inAny, shoreOf } from "./waterRegion";
import { plungeAccess } from "./bathing";
import { CHILD_RUN_SPEED, DT, RUN_SPEED, WALK_SPEED } from "../core/tuning";
import type { CharacterId, CoreState, Vec2 } from "../core/types";
import { CHARACTER_RADIUS, type Level } from "../level/layout";
import { moveCircle } from "./collision";
import { type AABB, circleOverlapsBox, length, scale } from "./geometry";

/** Collidable boxes for the current door state: closed high doors block (the sauna is never locked). */
export function wallsFor(level: Level, doors: CoreState["doors"]): AABB[] {
  const plunge = plungeAccess(level);
  const walls = [...level.walls.filter(b => b !== plunge.basin), ...plunge.rims, ...level.npcs, ...seatedFronts(level.npcs), ...VISITOR_BODIES];
  for (const id of ["kidsGate", "frontExit"] as const) if (doors[id] === "closed") walls.push(level.highDoors[id].blocker);
  return walls;
}

/** Clamp a move input to length ≤ 1. */
export function clampInput(move: Vec2): Vec2 {
  const len = length(move);
  if (!Number.isFinite(len) || len === 0) return { x: 0, z: 0 };
  return len > 1 ? scale(move, 1 / len) : move;
}

export { shoreBoxes } from "./waterRegion";

/**
 * One tick of Duck swimming outside the pond. The union's shore blocks Duck's
 * whole body (radius) like a wall, with the usual radius / sub-step circle
 * collision, so Duck glides along edges and corners and does not cross the
 * shore (the discrete collision can leave sub-millimetre contact at concave
 * corners). A start point that is not on water with clearance does not move
 * (no push-out jump from the floor), and a result off the water is discarded.
 */
export function stepDuckWater(pos: Vec2, move: Vec2, walls: readonly AABB[], water: readonly AABB[]): Vec2 {
  const dir = clampInput(move);
  if (dir.x === 0 && dir.z === 0) return pos;
  const r = CHARACTER_RADIUS.duck;
  const shore = shoreOf(water);
  if (!inAny(water, pos) || shore.some((b) => circleOverlapsBox(pos, r - DUCK_CLEARANCE_SLACK, b))) return pos;
  const q = moveCircle(pos, scale(dir, WALK_SPEED.duck * DT), r, [...walls, ...shore]);
  return inAny(water, q) ? q : pos;
}

/** Contact slack for the start-point check (collision leaves sub-mm overlaps at corners). */
const DUCK_CLEARANCE_SLACK = 1e-3;

/** One tick of walking or running on land. Duck cannot run. */
export function stepWalk(
  id: CharacterId,
  pos: Vec2,
  move: Vec2,
  run: boolean,
  walls: readonly AABB[],
  depth = 0,
  grade = 0,
): Vec2 {
  const dir = clampInput(move);
  if (dir.x === 0 && dir.z === 0) return pos;
  const resistance = Math.min(1, depth / (id === "child" ? .23 : .35));
  const landSpeed = run && id !== "duck" ? (id === "child" ? CHILD_RUN_SPEED : RUN_SPEED) : WALK_SPEED[id];
  const speed = (landSpeed + ((id === "child" ? .62 : 1.05) - landSpeed) * resistance) * (1 - .36*Math.min(1,grade));
  return moveCircle(pos, scale(dir, speed * DT), CHARACTER_RADIUS[id], walls);
}
