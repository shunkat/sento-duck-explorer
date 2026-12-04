// Original sauna artwork, built from the same metre coordinates as footing/collision.
// This manifest is also exported to Blender; the loaded world and fallback agree.
import { SAUNA_ROOM, SAUNA_CEILING_Y, SAUNA_TIERS, SAUNA_STEPS, SAUNA_GALLERY, SAUNA_SIDE_PARTITIONS, SAUNA_NPC_ANCHORS, SAUNA_NPC_BLOCKS } from "../level/sauna";
import type { AABB } from "../sim/geometry";

const linear = (c: number) => [16, 8, 0].map(s => { const v = ((c >> s) & 255) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
export const SAUNA_MATERIALS = {
  sauna_wood: { color: 0x674a31, linearColor: linear(0xa48c70), source: "cedar", roughness: .86 },
  sauna_wood_alt: { color: 0x5b412c, linearColor: linear(0x937c64), source: "cedar", roughness: .88 },
  sauna_edge: { color: 0x805d3c, linearColor: linear(0xb7a080), source: "cedar", roughness: .78 },
  sauna_wall: { color: 0x29251f, linearColor: linear(0x716856), source: "dark_cedar", roughness: .94 },
  sauna_ceiling: { color: 0x30271e, linearColor: linear(0x78664e), source: "dark_cedar", roughness: .94 },
  sauna_shadow: { color: 0x181510, linearColor: linear(0x181510), roughness: .96 },
  sauna_stone: { color: 0x34332e, linearColor: linear(0x34332e), roughness: .95 },
  sauna_lamp: { color: 0xb78544, linearColor: linear(0xb78544), roughness: .58, emissive: [.42, .18, .045] },
} as const;
export type SaunaMaterial = keyof typeof SAUNA_MATERIALS;
export type SaunaBox = { name: string; box: [number, number, number, number]; bottom: number; height: number; material: SaunaMaterial; part: "architecture" | "upper" | "ceiling"; bevel: number };
const boxes: SaunaBox[] = [];
function add(name: string, b: AABB, bottom: number, height: number, material: SaunaMaterial, part: SaunaBox["part"] = "architecture", bevel = 0): void {
  if (height <= 0) return;
  boxes.push({ name, box: [b.minX, b.minZ, b.maxX, b.maxZ], bottom, height, material, part, bevel: Math.min(bevel, height / 4) });
}
const rect = (minX: number, minZ: number, maxX: number, maxZ: number): AABB => ({ minX, minZ, maxX, maxZ });
function wall(name: string, b: AABB, bottom: number, top: number, material: SaunaMaterial = "sauna_wall"): void {
  if (bottom < 1) add(name + "_low", b, bottom, Math.min(top, 1) - bottom, material);
  if (top > 1) add(name + "_high", b, Math.max(1, bottom), top - Math.max(1, bottom), material, "upper");
}
function planks(name: string, b: AABB, top: number, width = .22): void {
  const count = Math.max(1, Math.ceil((b.maxX - b.minX) / width));
  for (let i = 0; i < count; i++) {
    const x0 = b.minX + (b.maxX - b.minX) * i / count, x1 = b.minX + (b.maxX - b.minX) * (i + 1) / count;
    add(name + "_plank_" + i, rect(x0 + .003, b.minZ + .003, x1 - .003, b.maxZ - .003), top - .055, .055, i % 3 ? "sauna_wood" : "sauna_wood_alt");
  }
}
const room = SAUNA_ROOM;
// A dark solid subfloor keeps the plank joints shaded, never transparent gaps.
add("sauna_foundation", rect(12.1, room.minZ + .1, room.maxX - .1, 3.9), -.13, .075, "sauna_shadow");
planks("sauna_entry_floor", rect(12.1, room.minZ + .1, 13.6, 3.9), 0);
for (const tier of SAUNA_TIERS) {
  const n = "sauna_tier_" + (tier.index + 1);
  add(n + "_riser", tier.foot, -.055, Math.max(.055, tier.floorY), "sauna_shadow");
  planks(n + "_foot", tier.foot, tier.floorY);
  // Genuine seat depth and lower foot terrace; visible legs and slatted fascia.
  planks(n + "_seat", tier.seat, tier.seatY, .15);
  add(n + "_noseline", rect(tier.seat.minX - .014, tier.seat.minZ, tier.seat.minX + .035, tier.seat.maxZ), tier.seatY - .07, .07, "sauna_edge");
  for (let i = 0; i < 3; i++)
    add(n + "_fascia_" + i, rect(tier.seat.minX + .045, tier.seat.minZ + .015, tier.seat.minX + .085, tier.seat.maxZ - .015), tier.floorY + .055 + i * .10, .075, "sauna_wood_alt");
  for (const z of [tier.seat.minZ + .12, tier.seat.maxZ - .2])
    add(n + "_leg_" + z, rect(tier.seat.minX + .12, z, tier.seat.maxX - .07, z + .075), tier.floorY, .35, "sauna_shadow");
  // Recessed diffuser, hidden below the projecting timber nose. Timber does not glow.
  add(n + "_recessed_light", rect(tier.seat.minX + .015, tier.seat.minZ + .1, tier.seat.minX + .026, tier.seat.maxZ - .1), tier.seatY - .092, .012, "sauna_lamp");
}
for (const [i, step] of SAUNA_STEPS.entries()) {
  add("sauna_stair_" + i + "_solid", step.box, -.055, step.top + .055, "sauna_wood_alt");
  planks("sauna_stair_" + i, step.box, step.top, .225);
  add("sauna_stair_" + i + "_edge", rect(step.box.minX, step.box.minZ, step.box.minX + .035, step.box.maxZ), step.top - .045, .045, "sauna_edge");
}
add("sauna_gallery_solid", SAUNA_GALLERY.box, -.055, SAUNA_GALLERY.floorY, "sauna_shadow");
planks("sauna_gallery", SAUNA_GALLERY.box, SAUNA_GALLERY.floorY);
for (const [i, p] of SAUNA_SIDE_PARTITIONS.entries()) wall("sauna_gallery_screen_" + i, p.box, 0, p.height, "sauna_wood_alt");
// Short benches behind the seated gallery visitors leave all three child gaps intact.
for (const a of SAUNA_NPC_ANCHORS) {
  if (a.standing) continue;
  const b = SAUNA_NPC_BLOCKS[Number(a.slot)]!;
  const seat = rect(b.minX, b.minZ + .03, b.maxX, b.maxZ - .03);
  planks("sauna_gallery_seat_" + a.slot, seat, a.floorY + .405, .15);
  for (const z of [seat.minZ + .03, seat.maxZ - .08]) add("sauna_gallery_seat_leg_" + a.slot + "_" + z, rect(seat.minX + .03, z, seat.maxX - .03, z + .05), a.floorY, .35, "sauna_shadow");
}
// Only the sauna's interior lining changes; the shared bath wall stays untouched.
wall("sauna_north_wall", rect(12, room.minZ, room.maxX, room.minZ + .1), 0, SAUNA_CEILING_Y);
wall("sauna_south_wall", rect(12.1, 3.9, room.maxX, 4.1), 0, SAUNA_CEILING_Y);
wall("sauna_east_wall", rect(room.maxX - .1, room.minZ + .1, room.maxX + .1, 3.9), 0, SAUNA_CEILING_Y);
wall("sauna_west_lining_north", rect(12.1002, room.minZ + .1, 12.14, 1.2), 0, SAUNA_CEILING_Y);
wall("sauna_west_lining_south", rect(12.1002, 2.4, 12.14, 3.9), 0, SAUNA_CEILING_Y);
wall("sauna_door_lintel", rect(11.9, 1.2, 12.14, 2.4), 2.25, SAUNA_CEILING_Y);
for (let z = room.minZ + .1, i = 0; z < 3.89; z += .19, i++)
  add("sauna_ceiling_board_" + i, rect(12.1, z + .003, room.maxX - .1, Math.min(3.9, z + .187)), SAUNA_CEILING_Y, .06, i % 3 ? "sauna_ceiling" : "sauna_wall", "ceiling");
// Backrests, shadow battens and upper-wall vents keep the room readable as carpentry.
add("sauna_ceiling_backing", rect(12.1, room.minZ + .1, room.maxX - .1, 3.9), SAUNA_CEILING_Y + .06, .04, "sauna_shadow", "ceiling");
for (const tier of SAUNA_TIERS.filter(t => t.index === 5)) for (const y of [.22, .43])
  add("sauna_backrest_" + tier.index + "_" + y, rect(tier.seat.maxX - .045, .13, tier.seat.maxX - .006, 2.44), tier.seatY + y, .15, "sauna_wood", "architecture");
for (let i = 0; i < 5; i++)
  add("sauna_vent_" + i, rect(20.755, .5, 20.78, .94), 3.48 + i * .048, .022, "sauna_shadow", "upper");
// Keep the heater out of the broad stair and preserve its collision footprint.
add("sauna_stove_body", rect(12.29, 3.08, 13.22, 3.72), .04, .81, "sauna_stone");
for (let i = 0; i < 4; i++) add("sauna_heater_guard_" + i, rect(12.2, 3, 13.3, 3.045), .13 + i * .22, .08, "sauna_wood");
for (let x = 12.36; x < 13.18; x += .18) for (let z = 3.17; z < 3.68; z += .16)
  add("sauna_stove_rock_" + x + "_" + z, rect(x, z, x + .14, z + .12), .85, .10, "sauna_stone");
add("sauna_exit_lamp_back", rect(12.15, 2.56, 12.23, 2.84), 2.03, .36, "sauna_shadow", "upper");
add("sauna_exit_lamp_diffuser", rect(12.23, 2.60, 12.25, 2.80), 2.08, .26, "sauna_lamp", "upper");

export const SAUNA_BOXES: readonly SaunaBox[] = boxes;
export const isSaunaArchitecture = (b: AABB): boolean => b.minX >= 11.89 && b.maxX <= room.maxX + .11 && b.minZ >= room.minZ - .11 && b.maxZ <= 4.11;
