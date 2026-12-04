// Original game dimensions, shared by collision, footing and the room artwork.
// Six open seating levels have a broad stair. The separate upper side gallery
// retains the three Child-only crowd gaps without blocking the main stair.
import { box, containsPoint } from "../sim/geometry";

export const SAUNA_ROOM = box(12, -2.1, 20.9, 4);
export const SAUNA_CEILING_Y = 4.4;
export const SAUNA_SEAT_RISE = .405;
export const SAUNA_STAIR_AISLE = box(13.6, 2.5, 20.8, 3.9);
export const SAUNA_TIERS = Array.from({ length: 6 }, (_, index) => {
  const x = 13.6 + index * 1.2;
  const floorY = index * .35;
  return { index, floorY, seatY: floorY + SAUNA_SEAT_RISE,
    foot: box(x, .1, x + .75, 3.9), seat: box(x + .75, .1, x + 1.2, 2.5) };
});
// The last landing stays flat; each earlier seat-width run contains two
// ordinary access steps rather than making the player climb a seat face.
export const SAUNA_STEPS = SAUNA_TIERS.flatMap(tier => {
  const x = tier.foot.maxX;
  return tier.index === 5
    ? [{ box: box(x, 2.5, x + .45, 3.9), top: tier.floorY }]
    : [0, 1].map(i => ({ box: box(x + i * .225, 2.5, x + (i + 1) * .225, 3.9), top: tier.floorY + (i + 1) * .175 }));
});
export const SAUNA_GALLERY = { box: box(13.6, -2, 20.8, -.1), floorY: 1.75 };
export const SAUNA_GALLERY_ENTRY = box(19.6, -.1, 20.35, .1);
export const SAUNA_SIDE_PARTITIONS = [
  { box: box(13.5, -2, 13.6, .1), height: 2.55 },
  { box: box(13.6, -.1, 19.6, .1), height: 2.55 },
  { box: box(20.35, -.1, 20.8, .1), height: 2.55 },
];
export const SAUNA_CROWD_GAPS = [14.7, 16.3, 17.9].map(x => ({
  box: box(x, -1.35, x + .45, -.75), width: .6,
}));
export const SAUNA_NPC_BLOCKS = SAUNA_CROWD_GAPS.flatMap(gap => [
  box(gap.box.minX, -2, gap.box.maxX, gap.box.minZ),
  box(gap.box.minX, gap.box.maxZ, gap.box.maxX, -.1),
]);
export const SAUNA_NPC_ANCHORS = SAUNA_NPC_BLOCKS.map((b, slot) => ({
  slot: String(slot), x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2,
  floorY: SAUNA_GALLERY.floorY, yaw: Math.PI / 2, standing: slot === 2,
}));
export const SAUNA_MILK = { x: 14.05, z: -1.05 };
// A straight, reversible route: all six levels first, then all three gaps.
export const SAUNA_ROUTE = [
  { x: 13.05, z: 2.1 }, { x: 13.05, z: 2.55 }, { x: 13.9, z: 3.2 },
  { x: 19.95, z: 3.2 }, { x: 19.95, z: -1.05 }, SAUNA_MILK,
];

export function saunaFloor(p: { x: number; z: number }): { ground: number; grade: number } | null {
  if (!containsPoint(SAUNA_ROOM, p)) return null;
  if (containsPoint(SAUNA_GALLERY.box, p) || containsPoint(SAUNA_GALLERY_ENTRY, p)) return { ground: 1.75, grade: 0 };
  for (const step of SAUNA_STEPS) if (containsPoint(step.box, p)) return { ground: step.top, grade: 0 };
  // The occupied seat also has the same supporting deck underneath it. Its
  // collision box prevents walking on the seat; foot probes at its front edge
  // must not accidentally fall through to the entrance's zero-height floor.
  for (const tier of SAUNA_TIERS) if (p.x >= tier.foot.minX && p.x <= tier.seat.maxX &&
    p.z >= tier.foot.minZ && p.z <= tier.foot.maxZ) return { ground: tier.floorY, grade: 0 };
  return { ground: 0, grade: 0 };
}
