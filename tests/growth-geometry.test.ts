// Growth route geometry (Requirement 11.4): Duck reaches two bottles on connected
// water only; each growth place fits the new body and has an exit wide enough
// for it, and no stage can skip ahead. Flood fills on a 5 cm grid with the
// real collision boxes.
import { describe, expect, it } from "vitest";
import { REACH } from "../src/core/tuning";
import type { CoreState, Vec2, ZoneId } from "../src/core/types";
import { AUTHORED_LEVEL, CHARACTER_RADIUS, LEVEL, passWidthOf } from "../src/level/layout";
import { circleOverlapsBox, distance } from "../src/sim/geometry";
import { shoreBoxes, wallsFor } from "../src/sim/movement";
import { bathFooting } from "../src/sim/bathing";
import { zoneAt } from "../src/sim/zones";

const STEP = 0.05;
const BOUNDS = { minX: LEVEL.narrowHole.box.minX - .3, maxX: 24, minZ: -9.2, maxZ: LEVEL.zones.find(z => z.id === "open_air")!.box.maxZ + .2 };

const COLUMNS = Math.ceil((BOUNDS.maxX - BOUNDS.minX) / STEP) + 1;
const CELL_COUNT = COLUMNS * (Math.ceil((BOUNDS.maxZ - BOUNDS.minZ) / STEP) + 1);
type Passable = (point: Vec2, cell: number) => boolean;

/** Return every reachable grid point, checking all four neighbors. */
function flood(start: Vec2, free: Passable): Vec2[] {
  const visited = new Uint8Array(CELL_COUNT);
  const pending: number[] = [];
  const reachable: Vec2[] = [];
  function visit(i: number, j: number) {
    const p = { x: BOUNDS.minX + i * STEP, z: BOUNDS.minZ + j * STEP };
    if (p.x < BOUNDS.minX || p.x > BOUNDS.maxX || p.z < BOUNDS.minZ || p.z > BOUNDS.maxZ) return;
    const cell = j * COLUMNS + i;
    if (visited[cell]) return;
    visited[cell] = 1;
    if (free(p, cell)) {
      reachable.push(p);
      pending.push(cell);
    }
  }
  visit(Math.round((start.x - BOUNDS.minX) / STEP), Math.round((start.z - BOUNDS.minZ) / STEP));
  while (pending.length) {
    const cell = pending.pop()!;
    const i = cell % COLUMNS, j = Math.floor(cell / COLUMNS);
    visit(i + 1, j);
    visit(i - 1, j);
    visit(i, j + 1);
    visit(i, j - 1);
  }
  return reachable;
}

const doors = (kidsGate: "open" | "closed", frontExit: "open" | "closed"): CoreState["doors"] => ({ kidsGate, frontExit });
const walker = (r: number, d: CoreState["doors"]): Passable => {
  const walls = wallsFor(LEVEL, d);
  // Only static clearance is shared. Each search still applies its own gap blocker.
  const clearance = new Int8Array(CELL_COUNT);
  return (p, cell) => {
    if (clearance[cell] === 0) {
      clearance[cell] = walls.some(w => circleOverlapsBox(p, r, w)) ? -1 : 1;
    }
    return clearance[cell] === 1;
  };
};
const zonesOf = (cells: Vec2[]) => new Set(cells.map(p => zoneAt(LEVEL, p)));
const reaches = (cells: Vec2[], target: Vec2, d: number) => cells.some(p => distance(p, target) <= d);

describe("clearances", () => {
  it("Duck-only gap 0.40 m, child passage 0.60 m, gate 1.0 m: each fits only the intended stages", () => {
    const gapZ0 = LEVEL.fixtures.find((f) => f.kind === "partition" && f.box.maxZ === 8.3)!.box.maxZ;
    const curb = LEVEL.fixtures.find((f) => f.kind === "curb")!.box;
    const gap = curb.minZ - gapZ0;
    const storage = LEVEL.fixtures.find((f) => f.kind === "storage")!.box;
    const passage = storage.minX - 0.1; // bath wall face at x 0.1
    const gate = LEVEL.highDoors.kidsGate.blocker;
    const gateW = gate.maxX - gate.minX;
    expect(gap).toBeCloseTo(0.4);
    expect(passage).toBeCloseTo(0.6);
    expect(gateW).toBeCloseTo(1.0);
    expect(passWidthOf("duck")).toBeLessThan(gap);
    expect(passWidthOf("child")).toBeGreaterThan(gap);
    expect(passWidthOf("child")).toBeLessThan(passage);
    expect(passWidthOf("adult")).toBeGreaterThan(passage);
    expect(passWidthOf("adult")).toBeLessThan(gateW);
  });
});

describe("Duck: connected water only", () => {
  const water = LEVEL.duckWater;
  const shore = shoreBoxes(water);
  const r = CHARACTER_RADIUS.duck;
  const swim = (p: Vec2) =>
    water.some((w) => p.x >= w.minX && p.x <= w.maxX && p.z >= w.minZ && p.z <= w.maxZ) &&
    ![...LEVEL.walls, ...shore].some((b) => circleOverlapsBox(p, r - 1e-3, b));
  const cells = flood(LEVEL.start, swim);

  it("from the tub Duck reaches both hole and pool bottles by swimming only", () => {
    expect(reaches(cells, LEVEL.nodes.milk1, REACH.milk)).toBe(true);
    expect(reaches(cells, LEVEL.nodes.milk2, REACH.milk)).toBe(true);
    expect(zonesOf(cells)).toEqual(new Set<ZoneId | null>(["bathwater", "bath", "kids_pool", "narrow_hole"]));
  });

  it("Duck never reaches the sauna or open-air bottles", () => {
    expect(reaches(cells, LEVEL.nodes.milk3, REACH.milk + 0.5)).toBe(false);
    expect(reaches(cells, LEVEL.nodes.milk4, REACH.milk + 0.5)).toBe(false);
  });
});

describe("Child: pool exit requires the narrow passage and adult-assisted gate", () => {
  const cells = flood(LEVEL.growthSpots.milk2, walker(CHARACTER_RADIUS.child, doors("closed", "closed")));

  it("fits the landing, walks the passage and reaches the guardian meeting gate", () => {
    expect(cells.length).toBeGreaterThan(100);
    expect(reaches(cells, LEVEL.highDoors.kidsGate.handle, REACH.handle)).toBe(true);
  });

  it("cannot leave: only the pool, the passage and the room (no way along the trough, through the hole or the gate)", () => {
    expect(zonesOf(cells)).toEqual(new Set<ZoneId | null>(["kids_pool", "kids_passage", "kids_room"]));
  });
});

describe("Adult: grows only at the open-air bath with a usable exit", () => {
  it.each(["milk4"] as const)("after growing at %s reaches drying, locker and front handle, not the street", (milk) => {
    const cells = flood(LEVEL.growthSpots[milk], walker(CHARACTER_RADIUS.adult, doors("open", "closed")));
    const z = zonesOf(cells);
    for (const id of ["bath", "changing", "reception", "common", "genkan", "sauna_entry", "open_air"] as const) expect(z.has(id), id).toBe(true);
    expect(z.has("street")).toBe(false);
    expect(z.has("kids_passage")).toBe(false);
    expect(reaches(cells, LEVEL.locker, REACH.locker)).toBe(true);
    expect(reaches(cells, LEVEL.highDoors.frontExit.handle, REACH.handle)).toBe(true);
    expect(reaches(cells, LEVEL.exitItems.shoeKey, REACH.shoeKey)).toBe(true);
    expect(reaches(cells, LEVEL.exitItems.shoeLocker, REACH.shoes)).toBe(true);

    // Compare reachable dry floor for the same adult body and open kids gate.
    // The old plunge and bath visitors use the source layout's original collision.
    const oldWalls = [...AUTHORED_LEVEL.walls, ...AUTHORED_LEVEL.npcs, AUTHORED_LEVEL.highDoors.frontExit.blocker];
    const before = flood(AUTHORED_LEVEL.growthSpots.milk4,
      p => !oldWalls.some(w => circleOverlapsBox(p,CHARACTER_RADIUS.adult,w)));
    const dryArea = (points: Vec2[], level: typeof LEVEL, zone: ZoneId) =>
      points.filter(p => zoneAt(level,p) === zone && bathFooting(level,p).depth === 0).length * STEP**2;
    expect(dryArea(cells,LEVEL,"bath") - dryArea(before,AUTHORED_LEVEL,"bath")).toBeGreaterThan(10);
    expect(dryArea(cells,LEVEL,"open_air") - dryArea(before,AUTHORED_LEVEL,"open_air")).toBeGreaterThan(18);
  });

  it("opening the front door lets Adult reach the street", () => {
    const cells = flood(LEVEL.growthSpots.milk4, walker(CHARACTER_RADIUS.adult, doors("open", "open")));
    expect(zonesOf(cells).has("street")).toBe(true);
  });
});

describe("sauna exploration cannot skip a crowd row", () => {
  it("Child reaches the bottle and returns; sealing any one gap removes the route", () => {
    const r = CHARACTER_RADIUS.child;
    const canWalk = walker(r, doors("open", "closed"));
    expect(reaches(flood(LEVEL.waypoints.saunaIn, canWalk), LEVEL.nodes.milk3, REACH.milk)).toBe(true);
    expect(reaches(flood(LEVEL.growthSpots.milk3, canWalk), LEVEL.waypoints.saunaIn, 0.1)).toBe(true);
    for (const gap of LEVEL.crowdGaps) {
      const cells = flood(LEVEL.waypoints.saunaIn, (p, cell) => canWalk(p, cell) && !circleOverlapsBox(p, r, gap.box));
      expect(reaches(cells, LEVEL.nodes.milk3, REACH.milk), JSON.stringify(gap.box)).toBe(false);
    }
  });
});
