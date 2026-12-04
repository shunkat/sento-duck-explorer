import { box, type AABB } from "../sim/geometry";

export const BATH_VISITORS = [
  { id: "pool", pos: { x: 4.05, z: 7.55 }, yaw: -Math.PI / 2 },
  { id: "tub", pos: { x: 8.8, z: 7.05 }, yaw: 0 },
  { id: "washing", pos: { x: 5.8, z: 1.45 }, yaw: Math.PI },
  { id: "bench", pos: { x: 6.5, z: 3.55 }, yaw: Math.PI / 2 },
] as const;

// With soles tucked under the knees, the seated silhouette projects under
// 20 cm past the bench. The short segment holds a standing guest.
const seatFronts = new WeakMap<readonly AABB[], AABB[]>();
export function seatedFronts(benches: readonly AABB[]): AABB[] {
  let fronts = seatFronts.get(benches);
  if (!fronts) {
    fronts = benches.filter(b => b.maxZ - b.minZ >= .6).map(b => {
      const center = (b.minZ + b.maxZ)/2;
      // The unchanged 0.9-scale seated model reaches 0.484 m forward
      // from its placement center. Narrow gallery seats must still protect
      // those knees/toes; the old 0.20 m extension assumed wider benches.
      const forward = Math.max(.20, .50 - (b.maxX - b.minX) / 2);
      return box(b.maxX, center-.23, b.maxX+forward, center+.23);
    });
    seatFronts.set(benches, fronts);
  }
  return fronts;
}

// The stationary feet occupy the same clearance for movement and the low camera.
export const VISITOR_BODIES = BATH_VISITORS.map(({pos,yaw}) => {
  const side = .22, front = .15;
  const dx = Math.abs(Math.cos(yaw))*side + Math.abs(Math.sin(yaw))*front;
  const dz = Math.abs(Math.sin(yaw))*side + Math.abs(Math.cos(yaw))*front;
  return box(pos.x-dx,pos.z-dz,pos.x+dx,pos.z+dz);
});
