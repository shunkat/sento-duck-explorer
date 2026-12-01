// Every irreversible exploration milestone can be rescued and continued using real inputs.
import { describe, expect, it } from "vitest";
import { takeSnapshot } from "../src/core/checkpoints";
import { CHARACTER_RADIUS, LEVEL } from "../src/level/layout";
import { circleOverlapsBox } from "../src/sim/geometry";
import { wallsFor } from "../src/sim/movement";
import * as R from "./helpers/route";
import { Sim } from "./helpers/sim";
const W = LEVEL.waypoints;
const allMilk = { milk1: "collected", milk2: "collected", milk3: "collected", milk4: "collected" };
const milestones = ["duckMilkFound", "childGrown", "escortJoined", "childMilkFound", "adultGrown", "shoeKeyFound", "shoesWorn"];

describe("checkpoints", () => {
  it("saves every bottle, escort and personal-belonging milestone", () => {
    const sim = new Sim(); R.fullRoute(sim);
    expect(Object.keys(sim.state.checkpoints).sort()).toEqual(["start", ...milestones].sort());
  });

  it("playing R restores every milestone and discards simultaneous actions and movement, then the route clears", () => {
    const sim = new Sim();
    const step = sim.step.bind(sim);
    const restored: string[] = [];
    sim.step = (input = {}) => {
      const events = step(input);
      const saved = events.find(e => e.kind === "checkpointSaved");
      if (saved?.kind === "checkpointSaved") {
        const snapshot = structuredClone(sim.state.checkpoints[saved.id]!);
        step({ restart: true, interact: true, move: { x: 1, z: 1 }, run: true, shout: true });
        expect(sim.state.player).toEqual(snapshot.player);
        expect(sim.state.guardian).toEqual(snapshot.guardian);
        expect(sim.state.milk).toEqual(snapshot.milk);
        expect(sim.state.belongings).toEqual(snapshot.belongings);
        expect(sim.lastEvents).toEqual([{ kind: "restored", id: saved.id }]);
        step(); sim.expectPlaying(); restored.push(saved.id);
      }
      return events;
    };
    R.fullRoute(sim);
    expect(restored).toEqual(milestones);
    expect(sim.log.filter(e => e.kind === "milkCollected")).toHaveLength(4);
    expect(sim.log.filter(e => e.kind === "shoeKeyCollected")).toHaveLength(1);
    expect(sim.log.filter(e => e.kind === "shoesWorn")).toHaveLength(1);
  });

  it("first Duck bottle restart keeps the small body in the hole and lets it return to the pool", () => {
    const sim = new Sim(); R.duckFindsFirstMilk(sim);
    sim.hold({ x: 1, z: 0 }, 15); sim.press("restart");
    expect(sim.state.player).toMatchObject({ stage: "duck", pos: LEVEL.growthSpots.milk1, zone: "narrow_hole" });
    sim.press("interact"); expect(sim.stage).toBe("duck");
    sim.walk([W.poolIn, W.milk1Swim]); sim.press("interact"); expect(sim.stage).toBe("child");
  });

  it("childGrown F1/R restores both Duck bottles and guardian position, then continues", () => {
    const sim = new Sim(); R.duckDrinksMilk1(sim);
    const snap = structuredClone(sim.state.checkpoints.childGrown!);
    sim.press("toggleTowel"); sim.press("dipTowel");
    expect(sim.state.outcome).toEqual({ kind: "gameOver", reason: "F1" }); sim.press("restart");
    expect(sim.state.player).toEqual(snap.player); expect(sim.state.guardian).toEqual(snap.guardian);
    R.childDrinksMilk2(sim); R.adultDriesAndDresses(sim); R.adultOpensFrontExit(sim); R.adultLeaves(sim);
  });

  it("escort F5/R keeps its request/open gate and actual position, never placing the adult ahead", () => {
    const sim = new Sim(); R.duckDrinksMilk1(sim); R.childAsksGuardian(sim);
    const snap = structuredClone(sim.state.checkpoints.escortJoined!);
    expect(snap.guardian.pos.x).toBeLessThan(2);
    sim.walk([W.saunaIn], { allowEnd: true });
    expect(sim.state.outcome).toEqual({ kind: "gameOver", reason: "F5" }); sim.press("restart");
    expect(sim.state.guardian).toEqual(snap.guardian); expect(sim.state.doors.kidsGate).toBe("open");
    sim.walk([W.gateOut, { x: 3.1, z: 2.3 }, W.bathMid, W.saunaDoorDry]); R.childDrinksSaunaMilk(sim);
  });

  it("sauna F6/R restores Child behind the crowd, which can still traverse back before growing", () => {
    const sim = new Sim(); R.duckDrinksMilk1(sim); R.childAsksGuardian(sim); R.childDrinksSaunaMilk(sim);
    const snap = structuredClone(sim.state.checkpoints.childMilkFound!);
    sim.press("shout"); expect(sim.state.outcome).toEqual({ kind: "gameOver", reason: "F6" }); sim.press("restart");
    expect(sim.state.player).toEqual(snap.player); expect(sim.state.guardian).toEqual(snap.guardian);
    expect(sim.state.milk.milk4).toBe("available");
    R.saunaToOpenAir(sim); sim.press("interact"); expect(sim.stage).toBe("adult");
  });

  it("F8 after wearing shoes restores that milestone, without duplicating key or undoing progress", () => {
    const sim = new Sim(); R.duckDrinksMilk1(sim); R.childDrinksMilk2(sim);
    R.adultDriesAndDresses(sim); R.adultOpensFrontExit(sim);
    const snap = structuredClone(sim.state.checkpoints.shoesWorn!);
    sim.walk([W.genkanIn, { x: 7.4, z: -7.0 }, { x: 4.8, z: -7.0 }, { x: 1.0, z: -7.0 }]);
    sim.hold({ x: -1, z: 0 }, 60);
    expect(sim.state.outcome).toEqual({ kind: "gameOver", reason: "F8" }); sim.press("restart");
    expect(sim.state.player).toEqual(snap.player); expect(sim.state.guardian).toEqual(snap.guardian);
    expect(sim.state.milk).toEqual(allMilk); expect(sim.state.belongings).toEqual({ shoeKey: "used", shoes: "worn" });
    expect(sim.state.doors).toEqual(snap.doors);
    R.adultOpensFrontExit(sim); R.adultLeaves(sim);
  });

  it("all saved positions fit the actual stage and copying a snapshot preserves current position", () => {
    const sim = new Sim(); R.fullRoute(sim);
    for (const snap of Object.values(sim.state.checkpoints)) {
      expect(wallsFor(LEVEL, snap.doors).some(w => circleOverlapsBox(snap.player.pos, CHARACTER_RADIUS[snap.player.stage] - 1e-3, w))).toBe(false);
    }
    expect(takeSnapshot(sim.state, "adultGrown", LEVEL).player.pos).toEqual(sim.state.player.pos);
  });
});
