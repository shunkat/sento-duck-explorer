import type { Vec2 } from "../core/types";
import type { AABB } from "./geometry";

export const inAny = (boxes: readonly AABB[], p: Vec2) =>
  boxes.some((b) => p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ);

/**
 * Land around the union of the water rects, as blocking boxes: the bounding
 * region (water grown by 1 m) is cut into a grid along every rect edge, and
 * each cell whose center is not on water becomes a box. Only the union's outer
 * boundary blocks, so the joints between overlapping rects stay open, and
 * concave corners (channel → tub) are solid land.
 */
export function shoreBoxes(water: readonly AABB[]): AABB[] {
  if (water.length === 0) return [];
  const m = 1;
  const xs = new Set<number>();
  const zs = new Set<number>();
  for (const w of water) {
    xs.add(w.minX).add(w.maxX);
    zs.add(w.minZ).add(w.maxZ);
  }
  const minX = Math.min(...xs) - m;
  const maxX = Math.max(...xs) + m;
  const minZ = Math.min(...zs) - m;
  const maxZ = Math.max(...zs) + m;
  xs.add(minX).add(maxX);
  zs.add(minZ).add(maxZ);
  const X = [...xs].sort((a, b) => a - b);
  const Z = [...zs].sort((a, b) => a - b);
  const out: AABB[] = [];
  for (let i = 0; i + 1 < X.length; i++) {
    for (let j = 0; j + 1 < Z.length; j++) {
      const c = { x: (X[i]! + X[i + 1]!) / 2, z: (Z[j]! + Z[j + 1]!) / 2 };
      if (!inAny(water, c)) out.push({ minX: X[i]!, maxX: X[i + 1]!, minZ: Z[j]!, maxZ: Z[j + 1]! });
    }
  }
  return out;
}

const SHORE = new WeakMap<readonly AABB[], AABB[]>();
export const shoreOf = (water: readonly AABB[]) => {
  let b = SHORE.get(water);
  if (!b) SHORE.set(water, (b = shoreBoxes(water)));
  return b;
};
