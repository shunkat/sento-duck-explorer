import { describe,expect,it } from "vitest";
import { advance } from "../src/loop";
import { createInitialState } from "../src/core/initialState";
import { tick } from "../src/core/tick";
import { DT, SAUNA_LIMIT } from "../src/core/tuning";
import { EMPTY_INPUT, MILK_IDS, type HumanId } from "../src/core/types";
import { LEVEL } from "../src/level/layout";
import { bathFooting, MAIN_BATH_DEPTH, PLUNGE_BOTTOM, plungeAccess } from "../src/sim/bathing";
import { isSauna } from "../src/sim/zones";
import { deriveView } from "../src/view/deriveView";
import { Sim } from "./helpers/sim";
import * as R from "./helpers/route";

const W = LEVEL.waypoints;
const stairs = plungeAccess(LEVEL);
const center = (stairs.left+stairs.right)/2;
const foot = {x:center,z:stairs.outside+.45};
const water = {x:center,z:stairs.inside-.11};
const around = W.tubNorth;
const clearOfRim = W.bathMid;
const fromDoor = [clearOfRim,around,foot];
const leaveWater = [foot,around,clearOfRim,W.saunaDoorDry];
const enterSauna = (sim: Sim) => { sim.press("interact"); sim.idle(120); sim.walk([W.saunaIn]); };

describe("actual bath entry, sauna time and finding milk", () => {
  it.each(["child","adult"] as const)("%s wades down and back up the real tub approach", stage => {
    const sim = humanAt(stage,7.5,5.0);
    const speeds: number[] = [];
    for (let i=0;i<180 && sim.pos().z < 6.3;i++) {
      const before = sim.pos().z;
      sim.step({move:{x:0,z:1}});
      const view = deriveView(sim.state,LEVEL);
      speeds.push((sim.pos().z-before)/DT);
      expect(view.focus.y - view.characters[stage].height/2).toBeCloseTo(bathFooting(LEVEL,sim.pos()).ground,7);
    }
    expect(bathFooting(LEVEL,sim.pos()).ground).toBeCloseTo(-MAIN_BATH_DEPTH);
    expect(speeds[speeds.length-1]!).toBeLessThan(speeds[0]!*.7);
    expect(sim.state.player.wet).toBe("wet");
    sim.idle(30);
    const stopped = sim.pos();
    sim.idle(30); expect(sim.pos()).toEqual(stopped);
    sim.walk([{x:7.5,z:5.0}]);
    expect(deriveView(sim.state,LEVEL).waterDepth).toBe(0);
    const land = sim.pos().z; sim.step({move:{x:0,z:-1}});
    expect((land-sim.pos().z)/DT).toBeCloseTo(speeds[0]!,6);
  });

  it.each(["child","adult"] as const)("%s gets the full time limit including slow foreground frames, then exits wet",stage => {
    const sim = humanAt(stage,W.saunaIn.x,W.saunaIn.z);
    sim.state.player.zone = "sauna_entry";
    const limit = SAUNA_LIMIT[stage];
    let s = sim.state;
    for (let second=0;second<limit-1;second++) {
      s = advance(s,0,1,() => EMPTY_INPUT,LEVEL).state;
      expect(isSauna(s.player.zone)).toBe(true);
    }
    expect(s.sauna.elapsed).toBeCloseTo(limit-1);
    s = advance(s,0,.983333333333,() => EMPTY_INPUT,LEVEL).state;
    expect(isSauna(s.player.zone)).toBe(true);
    const end = advance(s,0,DT,() => EMPTY_INPUT,LEVEL);
    expect(end.events.filter(e => e.kind === "saunaRest")).toHaveLength(1);
    expect(end.state.player).toMatchObject({pos:W.saunaDoorDry,zone:"bath",wet:"wet"});
    expect(end.state.milk).toEqual(sim.state.milk);
    expect(end.state.sauna).toEqual({elapsed:0,warmed:true,beacon:null});
    expect(end.state.outcome.kind).toBe("playing");
  });

  it("requires sauna then an actual plunge, and consumes one reveal per bottle", () => {
    const sim = new Sim();
    R.duckDrinksMilk1(sim); R.childAsksGuardian(sim);
    sim.walk([...fromDoor,water]);
    expect(bathFooting(LEVEL,sim.pos()).ground).toBeCloseTo(PLUNGE_BOTTOM);
    expect(sim.state.sauna.beacon).toBeNull();
    sim.walk(leaveWater); enterSauna(sim);
    expect(sim.state.sauna.warmed).toBe(true);
    expect(sim.state.sauna.beacon).toBeNull();
    sim.walk([W.saunaDoorDry,...fromDoor]);
    expect(sim.state.sauna.elapsed).toBe(0);
    expect(sim.state.sauna.beacon).toBeNull(); // dry beside the rim
    sim.walk([water]); sim.idle(120);
    expect(sim.log.filter(e=>e.kind === "clarity")).toHaveLength(1);
    expect(sim.state.sauna).toMatchObject({warmed:false,beacon:"milk3"});
    sim.walk(leaveWater); R.childDrinksSaunaMilk(sim);
    expect(sim.state.sauna.beacon).toBeNull(); // no automatic jump to milk4
    const partialTime = sim.state.sauna.elapsed;
    sim.press("restart");
    expect(sim.state.sauna.elapsed).toBeCloseTo(partialTime);
    expect(sim.state.sauna.warmed).toBe(true);
    sim.walk([...R.SAUNA_CROWD_ROUTE].reverse());
    sim.walk([W.saunaDoorDry,...fromDoor,water]);
    expect(sim.state.sauna.beacon).toBe("milk4");
    sim.walk([foot,W.eastAisle,W.openAirDoorBath,W.openAirIn,
      {x:18.8,z:7.2},{x:18.8,z:W.openAirMilkStand.z},W.openAirMilkStand]);
    sim.press("interact");
    expect(sim.stage).toBe("adult");
    expect(sim.state.sauna.beacon).toBeNull();
    expect(MILK_IDS.every(id=>sim.state.milk[id] === "collected")).toBe(true);
  });

  it("exits before accepting new input when a foreground stall exceeds the remaining time", () => {
    const pos = LEVEL.waypoints.saunaMilkStand;
    const sim = humanAt("child", pos.x, pos.z);
    sim.state.player.zone = "sauna_crowd";
    sim.state.sauna.elapsed = 59.5;
    const end = advance(sim.state, 0, 1, () => ({...EMPTY_INPUT, interact:true, move:{x:1,z:0}}), LEVEL);
    expect(end.events.map(event => event.kind)).toContain("saunaRest");
    expect(end.state.player.pos).toEqual(W.saunaDoorDry);
    expect(end.state.milk.milk3).toBe("available");
    expect(end.state.sauna.elapsed).toBe(0);
  });

  it("never reveals a collected bottle, even when an Adult takes another cold bath", () => {
    const sim = humanAt("adult",W.saunaDoorDry.x,W.saunaDoorDry.z);
    enterSauna(sim);
    sim.walk([W.saunaDoorDry,...fromDoor,water]);
    expect(sim.state.sauna).toMatchObject({warmed:false,beacon:null});
    expect(sim.log.some(e=>e.kind === "clarity")).toBe(false);
  });

  it.each(["child","adult"] as const)("%s applies frame-end input against the entire visit at the boundary",stage => {
    const sim = new Sim();
    R.duckDrinksMilk1(sim);
    if (stage === "child") {
      R.childAsksGuardian(sim);
      sim.press("interact"); sim.idle(120); sim.walk(R.SAUNA_CROWD_ROUTE);
    } else {
      R.childDrinksMilk2(sim);
      sim.walk([W.gateOut,{x:3.1,z:2.3},W.bathMid,W.saunaDoorDry]); enterSauna(sim);
    }
    expect(isSauna(sim.state.player.zone)).toBe(true);
    for (const over of [-.001,0,.001,.05,.08]) {
      const initial = structuredClone(sim.state);
      initial.sauna.elapsed = SAUNA_LIMIT[stage]-1+over;
      // Include time held over from the last frame as well as a full one-second stall.
      for (const carry of [0,.009]) {
        let samples=0;
        const r=advance(initial,carry,1-carry,()=>samples++===0
          ? {...EMPTY_INPUT,interact:stage==="child",shout:stage==="adult"} : EMPTY_INPUT,LEVEL);
        if (over >= 0) {
          expect(r.events.map(e=>e.kind)).toEqual(["saunaRest"]);
          expect(r.state.checkpoints).toEqual(initial.checkpoints);
          expect(r.state.milk).toEqual(initial.milk);
          expect(r.state.player).toMatchObject({pos:W.saunaDoorDry,wet:"wet"});
          expect(samples).toBe(1);
        } else if (stage==="child") {
          expect(r.state.milk.milk3).toBe("collected");
          expect(r.state.checkpoints.childMilkFound?.milk.milk3).toBe("collected");
          expect(r.state.checkpoints.childMilkFound?.sauna.elapsed).toBeCloseTo(59.999,7);
          expect(r.state.sauna.elapsed).toBeCloseTo(59.999,7);
          expect(isSauna(r.state.player.zone)).toBe(true);
        } else expect(r.state.outcome).toEqual({kind:"gameOver",reason:"F6"});
      }
    }
    // On a fast display the deadline can fall between two movement ticks.
    // It can also fall in the fraction left after one otherwise-valid tick.
    for (const [left,frame] of [[.005,.008],[.020,.025]] as const) {
      const initial = structuredClone(sim.state);
      initial.sauna.elapsed = SAUNA_LIMIT[stage]-left;
      const r = advance(initial,0,frame,()=>({...EMPTY_INPUT,interact:true,shout:true}),LEVEL);
      expect(r.events).toContainEqual({kind:"saunaRest"});
      expect(r.state.outcome.kind).toBe("playing");
      expect(r.state.milk).toEqual(initial.milk);
    }
    // A delayed frame outside the doorway has no previous sauna residence.
    const enter = humanAt(stage,11.995,1.8).state;
    enter.guardian = { at:8,pos:{...LEVEL.guardianPath[8]!},escortRequested:true };
    const r = advance(enter,0,2,()=>({...EMPTY_INPUT,move:{x:1,z:0}}),LEVEL);
    expect(isSauna(r.state.player.zone)).toBe(true);
    expect(r.state.sauna.elapsed).toBeCloseTo(r.ticks*DT,8);
    const restored = advance(sim.state,0,SAUNA_LIMIT[stage]+1,()=>({...EMPTY_INPUT,restart:true}),LEVEL);
    expect(restored.events[0]?.kind).toBe("restored");
    expect(restored.state.sauna).toEqual(sim.state.checkpoints[sim.state.lastCheckpoint]!.sauna);
  });

  it("keeps a failed or restored sauna tick from consuming time or another input", () => {
    const sim = humanAt("child",W.saunaIn.x,W.saunaIn.z);
    sim.state.player.zone = "sauna_entry"; sim.state.sauna.elapsed = 59.99;
    const failed = tick(sim.state,{...EMPTY_INPUT,shout:true},LEVEL);
    expect(failed.state.outcome).toEqual({kind:"gameOver",reason:"F6"});
    expect(failed.events.some(e => e.kind === "saunaRest")).toBe(false);
    const frozen = advance(failed.state,0,5,() => EMPTY_INPUT,LEVEL);
    expect(frozen.state.sauna.elapsed).toBe(59.99);
    const restored = advance(frozen.state,0,10,() => ({...EMPTY_INPUT,restart:true}),LEVEL);
    expect(restored.ticks).toBe(1);
    expect(restored.state.sauna).toEqual(createInitialState(LEVEL).sauna);
  });
});

// Local physics/timing cases set a valid stage without replaying the whole route.
function humanAt(stage: HumanId,x: number,z: number): Sim {
  const sim = new Sim();
  Object.assign(sim.state.player,{stage, pos:{x,z},zone:"bath",wet:"dry",towel:"head"});
  sim.state.milk.milk1=sim.state.milk.milk2="collected";
  if (stage === "adult") sim.state.milk.milk3=sim.state.milk.milk4="collected";
  sim.state.guardian.escortRequested = true;
  return sim;
}
