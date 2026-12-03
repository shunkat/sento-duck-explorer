// Ordered bottles make every small-body passage safe before irreversible growth.
import { describe, expect, it } from "vitest";
import { createInitialState, zoneOf } from "../src/core/initialState";
import { interactTarget, segmentBlocked } from "../src/core/actions";
import { checkInvariants } from "../src/core/invariants";
import { tick } from "../src/core/tick";
import { REACH } from "../src/core/tuning";
import { EMPTY_INPUT, MILK_IDS, type GameState, type Vec2 } from "../src/core/types";
import { CHARACTER_RADIUS, LEVEL } from "../src/level/layout";
import { circleOverlapsBox } from "../src/sim/geometry";
import { wallsFor } from "../src/sim/movement";
import * as R from "./helpers/route";
import { Sim } from "./helpers/sim";
const N = LEVEL.nodes;
const W = LEVEL.waypoints;
const E = (s: GameState, extra: Partial<typeof EMPTY_INPUT> = {}) => tick(s, { ...EMPTY_INPUT, interact: true, ...extra }, LEVEL);
function at(stage: "duck" | "child" | "adult", pos: Vec2): GameState {
  const s = createInitialState(LEVEL);
  Object.assign(s.player, { stage, pos: { ...pos }, zone: zoneOf(LEVEL, pos) });
  if (stage !== "duck") { s.milk.milk1 = s.milk.milk2 = "collected"; s.player.towel = "head"; }
  if (stage === "adult") s.milk.milk3 = s.milk.milk4 = "collected";
  return s;
}

describe("milk pickup rules", () => {
  it("first bottle stays Duck inside the hole; pool bottle grows Child exactly once with no extra move", () => {
    const sim = new Sim(); R.duckFindsFirstMilk(sim);
    expect(sim.state.player.zone).toBe("narrow_hole");
    sim.press("interact"); expect(sim.stage).toBe("duck");
    sim.walk([W.poolIn, W.milk1Swim]);
    const before = sim.pos();
    const events = sim.step({ interact: true, move: { x: 1, z: 0 }, run: true });
    expect(events).toContainEqual({ kind: "grew", milk: "milk2", from: "duck", to: "child" });
    expect(sim.pos()).toEqual(before);
    expect(sim.state.lastCheckpoint).toBe("childGrown");
    sim.press("interact"); expect(sim.log.filter((e) => e.kind === "grew")).toHaveLength(1);
  });

  it("visiting the pool first explains the hole bottle, changes nothing and remains completable", () => {
    const sim = new Sim();
    sim.walk([W.tubWestDeep, W.troughGap, W.poolIn, W.milk1Swim]);
    const target = interactTarget(sim.state, LEVEL);
    expect(target).toMatchObject({ id: "milk2", available: false });
    expect(target!.label).toContain("1本目");
    const before = structuredClone(sim.state.milk);
    expect(sim.press("interact").some(e => e.kind === "rejected")).toBe(true);
    expect(sim.state.milk).toEqual(before); expect(sim.stage).toBe("duck");
    sim.walk([W.poolIn, W.tubMilkSwim]); sim.press("interact");
    expect(sim.stage).toBe("duck");
    sim.walk([W.poolIn, W.milk1Swim]); sim.press("interact");
    expect(sim.stage).toBe("child");
    R.childDrinksMilk2(sim); R.adultDriesAndDresses(sim); R.adultOpensFrontExit(sim); R.adultLeaves(sim);
  });

  it("out of reach leaves the hole bottle available", () => {
    const r = E(at("duck", { x: N.milk1.x + REACH.milk + 0.2, z: N.milk1.z }));
    expect(r.state.milk.milk1).toBe("available"); expect(r.state.player.stage).toBe("duck");
  });

  it("cannot pick up a bottle through a partition", () => {
    const level = { ...LEVEL, nodes: { ...N, milk3: { x: 2.6, z: 3.5 } } };
    const r = tick(at("child", { x: 2.04, z: 3.5 }), { ...EMPTY_INPUT, interact: true }, level);
    expect(r.state.milk.milk3).toBe("available");
  });

  it("all actual bottles have a reachable side with a clear line", () => {
    const points = [W.tubMilkSwim, W.milk1Swim, W.saunaMilkStand, W.openAirMilkStand];
    const walls = wallsFor(LEVEL, { kidsGate: "closed", frontExit: "closed" });
    MILK_IDS.forEach((id, i) => {
      expect(Math.hypot(points[i]!.x - N[id].x, points[i]!.z - N[id].z)).toBeLessThanOrEqual(REACH.milk);
      expect(segmentBlocked(points[i]!, N[id], walls)).toBe(false);
    });
  });

  it("Duck cannot collect either Child bottle even if placed within reach", () => {
    for (const id of ["milk3", "milk4"] as const) {
      const r = E(at("duck", N[id]));
      expect(r.state.milk[id]).toBe("available");
      expect(r.events).toContainEqual({ kind: "rejected", reason: "この牛乳びんは子どものときに飲めます" });
    }
  });
});

describe("Child growth", () => {
  it("sauna bottle stays Child; open-air bottle preserves the person's state and grows atomically", () => {
    let s = at("child", W.saunaMilkStand);
    Object.assign(s.player, { wet: "dry", clothing: "clothed", towel: "held" });
    s = E(s).state; expect(s.player.stage).toBe("child");
    Object.assign(s.player, { pos: W.openAirMilkStand, zone: "open_air" });
    const grown = E(s, { move: { x: 1, z: 0 } });
    expect(grown.state.player).toMatchObject({ stage: "adult", wet: "dry", clothing: "clothed", towel: "held", pos: W.openAirMilkStand });
    expect(checkInvariants(grown.state)).toEqual([]);
  });

  it("growth next to the outdoor bath uses a safe larger-body fallback", () => {
    const s = at("child", { x: N.milk4.x, z: LEVEL.fixtures.find(f => f.kind === "outdoorBath")!.box.maxZ + .27 }); s.milk.milk3 = "collected";
    const grown = E(s);
    expect(grown.state.player.stage).toBe("adult"); expect(grown.state.player.pos).toEqual(LEVEL.growthSpots.milk4);
    expect(wallsFor(LEVEL, grown.state.doors).some(w => circleOverlapsBox(grown.state.player.pos, CHARACTER_RADIUS.adult, w))).toBe(false);
  });

  it("each checkpoint fits its actual stage, including Duck in the hole and Child behind the crowd", () => {
    const walls = wallsFor(LEVEL, { kidsGate: "closed", frontExit: "closed" });
    const stages = { milk1: "duck", milk2: "child", milk3: "child", milk4: "adult" } as const;
    for (const id of MILK_IDS) expect(walls.some(w => circleOverlapsBox(LEVEL.growthSpots[id], CHARACTER_RADIUS[stages[id]], w)), id).toBe(false);
  });

  it("early open-air milk remains available, then sauna/backtracking/open-air completes safely", () => {
    const sim = new Sim(); R.duckDrinksMilk1(sim); R.childAsksGuardian(sim);
    sim.walk([W.bathMid, W.tubNorth, W.eastAisle, W.openAirDoorBath, W.openAirIn, { x: 18.8, z: 7.2 }, { x:18.8, z:W.openAirMilkStand.z }, W.openAirMilkStand]);
    expect(interactTarget(sim.state, LEVEL)).toMatchObject({ id: "milk4", available: false });
    sim.press("interact"); expect(sim.state.milk.milk4).toBe("available");
    R.openAirToBath(sim); sim.walk([{ x: 3.1, z: 2.3 }, W.bathMid, W.saunaDoorDry]);
    R.childDrinksSaunaMilk(sim); expect(sim.stage).toBe("child");
    R.saunaToOpenAir(sim); sim.press("interact"); expect(sim.stage).toBe("adult");
    R.adultDriesAndDresses(sim); R.adultOpensFrontExit(sim); R.adultLeaves(sim);
  });
});
