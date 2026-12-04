import { Box3, SkinnedMesh, Vector3 } from "three";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { GameState, HumanId } from "../src/core/types";
import { DT, WALK_SPEED } from "../src/core/tuning";
import { CHARACTER_RADIUS, LEVEL } from "../src/level/layout";
import { SAUNA_ROUTE } from "../src/level/sauna";
import { loadBathTiles } from "./helpers/bathTiles";
import { startRigEntry } from "./helpers/rigEntry";
import { childDrinksMilk2, duckDrinksMilk1 } from "./helpers/route";
import { Sim } from "./helpers/sim";

type Outfit = "clothed" | "unclothed";
const way = LEVEL.waypoints;
const starts = {} as Record<HumanId,GameState>;
let tiles: Awaited<ReturnType<typeof loadBathTiles>>;
beforeAll(async () => {
  tiles = await loadBathTiles(new Box3(new Vector3(0,-.3,0),new Vector3(12.5,.7,11.2)));
  for (const age of ["child","adult"] as const) {
    const sim = new Sim();
    duckDrinksMilk1(sim);
    if (age==="adult") childDrinksMilk2(sim);
    else {
      sim.walk([way.passageSouth,way.passageNorth,way.gateIn]);
      sim.idle(180);
      sim.press("interact");
    }
    sim.walk([way.gateOut,{x:3.1,z:2.3},way.bathMid,way.tubNorth,way.eastAisle]);
    expect(sim.stage).toBe(age);
    expect(sim.state.doors.kidsGate).toBe("open");
    starts[age]=sim.state;
  }
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function character(age: HumanId, outfit: Outfit, prepare: (s: GameState) => void) {
  const rig = await startRigEntry(age,s => { prepare(s); s.player.clothing=outfit; });
  const skin = rig.root.getObjectByName(outfit==="clothed" ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
  const point = (i: number) => skin.getVertexPosition(i,new Vector3()).applyMatrix4(skin.matrixWorld);
  const shoes = Array.from({length:skin.geometry.getAttribute("position").count},(_,i) => {
    const rest=rig.root.worldToLocal(point(i));
    return {i,x:rest.x,y:rest.y,side:rest.x < 0 ? 0 : 1};
  }).filter(v=>Math.abs(v.x)>.015 && v.y<.14);
  const frame = () => {
    const view = rig.frame();
    rig.root.updateWorldMatrix(true,false);
    rig.root.updateMatrixWorld(true);
    return view;
  };
  frame(); frame();
  return {...rig,point,shoes,frame};
}

const forward = new Vector3(0,0,1);
for (const outfit of ["unclothed","clothed"] as const) {
  it(`fits the ${outfit} child through the narrow passage and the gate when opened`,async () => {
    const sim=new Sim();
    duckDrinksMilk1(sim);
    sim.walk([way.passageSouth]);
    const {input,frame,point,shoes,key}=await character("child",outfit,s=>Object.assign(s,sim.state));
    const storage=LEVEL.fixtures.find(f=>f.kind==="storage")!.box;
    input("KeyD","keydown");
    let view=frame(), narrowFrames=0, left=Infinity,right=-Infinity;
    for (let n=0;n<170 && view.focus.z>4.18;n++) {
      view=frame();
      for (const {i} of shoes) {
        const p=point(i);
        if (p.z>storage.minZ && p.z<storage.maxZ) {
          left=Math.min(left,p.x); right=Math.max(right,p.x); narrowFrames++;
        }
      }
    }
    input("KeyD","keyup");
    expect(view.focus.z).toBeLessThan(4.2);
    expect(narrowFrames).toBeGreaterThan(100);
    expect(left).toBeGreaterThan(.09999);
    expect(right).toBeLessThan(storage.minX+.00001);
    input("KeyS","keydown");
    for(let n=0;n<65 && view.focus.x<way.gateIn.x;n++) view=frame();
    input("KeyS","keyup");
    const panel=tiles.wallFace(new Vector3(way.gateIn.x,.13,way.gateIn.z),new Vector3(0,0,-1),"growth_kids_gate").z;
    input("KeyD","keydown");
    let front=Infinity;
    for(let n=0;n<120;n++) {
      view=frame();
      for (const {i} of shoes) {
        const p=point(i);
        if(p.y>.02) front=Math.min(front,p.z);
      }
    }
    expect(view.doorsOpen.kidsGate).toBe(false);
    expect(front).toBeGreaterThan(panel-.00001);
    expect(view.focus.z).toBeCloseTo(LEVEL.highDoors.kidsGate.blocker.maxZ+CHARACTER_RADIUS.child,4);
    key("KeyE");
    for(let n=0;n<46;n++) view=frame();
    input("KeyD","keyup");
    expect(view.doorsOpen.kidsGate).toBe(true);
    expect(view.focus.z).toBeLessThan(LEVEL.highDoors.kidsGate.blocker.minZ-.3);
  });
}

for (const age of ["child","adult"] as const) for (const outfit of ["unclothed","clothed"] as const) {
  it(`keeps the first sauna gap the right width for the ${outfit} ${age}`,async () => {
    const sim=new Sim();
    sim.state=structuredClone(starts[age]);
    sim.walk([way.tubNorth,way.bathMid,way.saunaDoorDry]);
    sim.press("interact"); sim.idle(120);
    sim.walk([way.saunaIn,...SAUNA_ROUTE.slice(0,-1),{x:19,z:-1.05}]);
    const {input,frame,shoes,point}=await character(age,outfit,s=>Object.assign(s,sim.state));
    const gap=LEVEL.crowdGaps[2]!.box;
    let crossed=false;
    input("KeyW","keydown");
    for (let n=0;n<80;n++) {
      const view=frame();
      crossed ||= view.focus.x < gap.minX;
      for (const {i} of shoes) {
        const p=point(i);
        if (p.x<=gap.minX || p.x>=gap.maxX) continue;
        expect(p.z).toBeGreaterThanOrEqual(gap.minZ-.00001);
        expect(p.z).toBeLessThanOrEqual(gap.maxZ+.00001);
      }
      if (crossed) break;
    }
    input("KeyW","keyup");
    expect(crossed).toBe(age==="child");
  });
  it.each(["direct","diagonal","restart","immediate reversal"] as const)(`keeps both ${outfit} ${age} shoes inside the dry bath wall on a %s approach`,async path => {
    const along = age==="child" ? 183 : 97, across = age==="child" ? 164 : 87;
    const step=WALK_SPEED[age]*DT;
    // Start within the reached aisle, so both walking speeds take the last
    // turn at the same point without moving the character during the run.
    const origin={x:7.545557+across*step,z:9.305489-along*step};
    const {frame,input,shoes,point}=await character(age,outfit,s=>{
      Object.assign(s,structuredClone(starts[age]));
      expect(Math.hypot(origin.x-s.player.pos.x,origin.z-s.player.pos.z)).toBeLessThan(.06);
      s.player.pos=origin;
    });
    const held = (key: string, count: number) => {
      input(key,"keydown");
      let view=frame();
      for (let i=1;i<count;i++) view=frame();
      input(key,"keyup");
      return view.focus;
    };
    held("KeyA",along);
    const start=held("KeyW",across);
    expect(start.x).toBeCloseTo(7.545557,6);
    expect(start.z).toBeCloseTo(9.305489,6);
    const wall = tiles.wallFace(new Vector3(7.648401,.046423,10.35),forward).z;
    expect(wall).toBeCloseTo(10.899999619,6);
    let peak = -Infinity, at=start.z;
    let maxSlip=0,maxStance=0, support=-Infinity;
    const last = new Map<number,{p:Vector3; origin:Vector3}>();
    const sample = () => {
      const view=frame();
      const toes=[new Vector3(0,0,-Infinity),new Vector3(0,0,-Infinity)];
      const gaps=[Infinity,Infinity];
      for (const {i,side,y} of shoes) {
        const p=point(i);
        if (p.y>0 && p.z>toes[side]!.z) toes[side]=p;
        if (y>=.028) continue;
        if (p.z>wall) { last.delete(i); continue; }
        const gap=p.y-tiles.height(p);
        gaps[side]=Math.min(gaps[side]!,gap);
        if (Math.abs(gap)>.004) { last.delete(i); continue; }
        const old=last.get(i), origin=old?.origin ?? p;
        if (old) {
          maxSlip=Math.max(maxSlip,Math.hypot(p.x-old.p.x,p.z-old.p.z));
          maxStance=Math.max(maxStance,Math.hypot(p.x-origin.x,p.z-origin.z));
        }
        last.set(i,{p,origin});
      }
      support=Math.max(support,Math.min(...gaps));
      let gap=Infinity;
      for (const p of toes) {
        const surface=tiles.wallFace(new Vector3(p.x,p.y,10.35),forward);
        gap=Math.min(gap,surface.z-p.z);
      }
      peak=Math.max(peak,-gap);
      at=view.focus.z;
      return view;
    };
    if (path==="restart") for(let i=0;i<90;i++) sample();
    input("KeyA","keydown");
    if (path==="diagonal") input("KeyS","keydown");
    const walkingFrames=path==="immediate reversal" ? (age==="child" ? 63 : 33) : 145;
    for (let i=0;i<walkingFrames;i++) {
      sample();
      if (i===52 && path==="diagonal") input("KeyS","keyup");
    }
    expect(at).toBeCloseTo(wall-CHARACTER_RADIUS[age],5);
    const stopped=at;
    input("KeyA","keyup");
    if (path!=="immediate reversal") for(let i=0;i<35;i++) sample();
    expect(at).toBe(stopped);
    input("KeyD","keydown");
    for(let i=0;i<28;i++) sample();
    input("KeyD","keyup");
    expect(at).toBeLessThan(stopped-.4);
    expect(peak,"outermost deformed toe against the wall at its height").toBeLessThan(.00001);
    expect(maxSlip).toBeLessThan(.006);
    expect(maxStance).toBeLessThan(.015);
    expect(support).toBeLessThan(.015);
  });
}
