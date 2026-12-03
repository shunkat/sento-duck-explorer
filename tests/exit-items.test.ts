import { describe, expect, it } from "vitest";
import { interactTarget } from "../src/core/actions";
import { createInitialState } from "../src/core/initialState";
import { tick } from "../src/core/tick";
import { EMPTY_INPUT } from "../src/core/types";
import { LEVEL } from "../src/level/layout";
import * as R from "./helpers/route";
import { Sim } from "./helpers/sim";
const W = LEVEL.waypoints;

describe("personal key and shoes", () => {
  it("Child cannot take the high garden key; Adult returns for it and then clears", () => {
    const sim = new Sim(); R.duckDrinksMilk1(sim); R.childAsksGuardian(sim); R.childDrinksSaunaMilk(sim); R.saunaToOpenAir(sim);
    sim.walk([{ x: 18.8, z: 7.2 }, W.gardenGateOut, W.gardenIn, LEVEL.exitItems.shoeKey]);
    expect(interactTarget(sim.state, LEVEL)).toMatchObject({ kind: "shoeKey", available: false });
    sim.press("interact"); expect(sim.state.belongings).toEqual({ shoeKey: "garden", shoes: "locker" });
    sim.walk([W.gardenIn, W.gardenGateOut, { x: 18.8, z: 7.2 }, { x:18.8, z:W.openAirMilkStand.z }, W.openAirMilkStand]); sim.press("interact");
    R.adultCollectsShoeKey(sim); R.adultDriesAndDresses(sim); R.adultGetsShoes(sim); R.adultOpensFrontExit(sim); R.adultLeaves(sim);
    expect(sim.log.filter(e => e.kind === "shoeKeyCollected")).toHaveLength(1);
    expect(sim.log.filter(e => e.kind === "shoesWorn")).toHaveLength(1);
  });

  it("grown/dry/dressed Adult cannot skip the garden or the shoe locker", () => {
    const sim = new Sim(); R.duckDrinksMilk1(sim); R.childDrinksMilk2(sim);
    sim.walk([W.gateOut,W.bathDoorDry]); sim.press("interact");
    sim.walk([W.changingIn,{x:LEVEL.locker.x + 0.6,z:LEVEL.locker.z}]); sim.press("interact");
    sim.walk([W.lockerAisle,W.screenPassage,W.receptionDoorIn,W.receptionIn,W.genkanIn,W.frontExitIn]);
    expect(interactTarget(sim.state, LEVEL)).toMatchObject({ kind:"highDoor", available:false });
    expect(sim.press("interact").some(e => e.kind === "rejected" && e.reason.includes("庭"))).toBe(true);
    sim.hold({x:1,z:0},90); expect(sim.state.doors.frontExit).toBe("closed"); sim.expectPlaying();
    sim.walk([W.genkanIn,{x:LEVEL.exitItems.shoeLocker.x,z:-7.75}]);
    sim.press("interact"); expect(sim.state.belongings.shoes).toBe("locker");
  });

  it("the key alone cannot open the front door; wearing shoes consumes it exactly once", () => {
    const sim = new Sim(); R.duckDrinksMilk1(sim); R.childDrinksMilk2(sim); R.adultDriesAndDresses(sim);
    sim.walk([W.lockerAisle,W.screenPassage,W.receptionDoorIn,W.receptionIn,W.genkanIn,W.frontExitIn]);
    sim.press("interact"); expect(sim.state.doors.frontExit).toBe("closed");
    expect(sim.state.belongings).toEqual({shoeKey:"held",shoes:"locker"});
    R.adultGetsShoes(sim); sim.press("interact");
    expect(sim.log.filter(e => e.kind === "shoesWorn")).toHaveLength(1);
    R.adultOpensFrontExit(sim); R.adultLeaves(sim);
  });

  it("wet or unclothed people cannot retrieve shoes, and a wall blocks either item", () => {
    for (const condition of ["wet", "unclothed"] as const) {
      const s = createInitialState(LEVEL);
      Object.assign(s.player,{stage:"adult",pos:{x:9.5,z:-7.75},zone:"genkan",wet:condition === "wet" ? "wet":"dry",clothing:condition === "unclothed" ? "unclothed":"clothed",towel:"head"});
      s.milk={milk1:"collected",milk2:"collected",milk3:"collected",milk4:"collected"}; s.belongings.shoeKey="held";
      const r = tick(s,{...EMPTY_INPUT,interact:true},LEVEL);
      expect(r.state.belongings).toEqual(s.belongings);
      expect(r.events.some(e=>e.kind==="rejected")).toBe(true);
    }
    const s=createInitialState(LEVEL); s.player.stage="adult"; s.player.pos={x:22.1,z:9.4}; s.player.zone="pond_entrance";
    const wall={minX:21.8,maxX:22.4,minZ:9.65,maxZ:9.75};
    expect(tick(s,{...EMPTY_INPUT,interact:true},{...LEVEL,walls:[...LEVEL.walls,wall]}).state.belongings.shoeKey).toBe("garden");
  });

  it("clear guard rejects incomplete belongings even if an already-open door is injected", () => {
    for (const belongings of [{shoeKey:"garden",shoes:"locker"},{shoeKey:"held",shoes:"locker"},{shoeKey:"held",shoes:"worn"}] as const) {
      let s=createInitialState(LEVEL);
      Object.assign(s.player,{stage:"adult",pos:{x:10.99,z:-7},zone:"genkan",wet:"dry",clothing:"clothed",towel:"head"});
      s.doors.frontExit="open"; s.belongings={...belongings};
      s=tick(s,{...EMPTY_INPUT,move:{x:1,z:0}},LEVEL).state;
      expect(s.player.zone).toBe("street"); expect(s.outcome.kind).toBe("playing");
    }
  });
});
