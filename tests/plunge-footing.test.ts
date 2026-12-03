import { SkinnedMesh, Vector3 } from "three";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { LEVEL } from "../src/level/layout";
import { PLUNGE_RIM, plungeAccess } from "../src/sim/bathing";
import { loadBathTiles } from "./helpers/bathTiles";
import { startRigEntry } from "./helpers/rigEntry";

let tiles: Awaited<ReturnType<typeof loadBathTiles>>;
beforeAll(async () => { tiles = await loadBathTiles(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const start = {x:11.102030277,z:6.290176394};
const ramp = plungeAccess(LEVEL);
const xz = (a: Vector3,b: Vector3) => Math.hypot(a.x-b.x,a.z-b.z);

async function walker(age: "child" | "adult", clothing: "clothed" | "unclothed") {
  const {root,input,frame} = await startRigEntry(age,s => {
    Object.assign(s.player,{pos:{...start},zone:"bath",clothing,wet:"wet",towel:"head"});
    s.guardian.escortRequested = true;
    s.doors.kidsGate = "open";
    s.sauna.warmed = true;
  });
  const skin = root.getObjectByName(clothing==="clothed" ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
  const vertex = (i: number) => skin.getVertexPosition(i,new Vector3()).applyMatrix4(skin.matrixWorld);
  const rest = Array.from({length:skin.geometry.attributes.position!.count},(_,i)=>root.worldToLocal(vertex(i)));
  const shoes = rest.flatMap((p,i)=>Math.abs(p.x)>.015 && p.y<.14 ? [{i,sole:p.y<.028,side:p.x<0 ? 0 : 1}] : []);
  function soleSeparation(point: (i: number) => Vector3) {
    const centers = [new Vector3(),new Vector3()], count = [0,0];
    for (const {i,sole,side} of shoes) {
      if (!sole) continue;
      centers[side]!.add(point(i));
      count[side] = count[side]!+1;
    }
    return xz(centers[0]!.divideScalar(count[0]!),centers[1]!.divideScalar(count[1]!));
  }
  const restWidth = soleSeparation(i=>rest[i]!);
  const north = tiles.innerFace("north",new Vector3(11.214629,.132568,3.4));
  const west = tiles.innerFace("west"), east = tiles.innerFace("east");
  expect(north).toBeCloseTo(ramp.rims[0]!.maxZ,5);
  expect(west).toBeCloseTo(ramp.rims[1]!.maxX,5);
  expect(east).toBeCloseTo(ramp.rims[2]!.minX,5);
  const anchors = new Map<number,Vector3>();
  let previous = new Map<number,{p:Vector3;gap:number}>();
  const m = {frame:0,stance:0,penetration:0,contacts:[0,0],low:Infinity,high:-Infinity,
    lift:0,jump:0,rise:0,still:0,depth:0,sidePenetration:0,nearestWall:Infinity};
  const draw = () => {
    const view = frame();
    root.updateWorldMatrix(true,false);
    root.updateMatrixWorld(true);
    const current = new Map<number,{p:Vector3;gap:number}>();
    const gaps = [Infinity,Infinity];
    let slip = 0, shift = 0;
    for (const {i,sole,side} of shoes) {
      const p = vertex(i);
      if (view.focus.z < ramp.inside && p.y < PLUNGE_RIM && p.z < ramp.inside+.01) {
        m.penetration = Math.max(m.penetration,north-p.z);
        m.nearestWall = Math.min(m.nearestWall,p.z-north);
        m.sidePenetration = Math.max(m.sidePenetration,west-p.x,p.x-east);
      }
      if (!sole) continue;
      const gap = p.y-tiles.height(p);
      current.set(i,{p,gap});
      gaps[side] = Math.min(gaps[side]!,gap);
      const last = previous.get(i);
      if (last) {
        const movement = xz(p,last.p);
        m.jump = Math.max(m.jump,movement);
        m.rise = Math.max(m.rise,Math.abs(p.y-last.p.y));
        shift = Math.max(shift,movement,Math.abs(p.y-last.p.y));
        if (Math.abs(last.gap)<=.004 && Math.abs(gap)<=.004) {
          const anchor = anchors.get(i) ?? last.p;
          anchors.set(i,anchor);
          slip = Math.max(slip,movement);
          m.stance = Math.max(m.stance,xz(p,anchor));
          m.contacts[side] = m.contacts[side]!+1;
          m.frame = Math.max(m.frame,movement);
        } else anchors.delete(i);
      }
    }
    m.low = Math.min(m.low,...gaps);
    m.high = Math.max(m.high,Math.min(...gaps));
    m.lift = Math.max(m.lift,Math.max(...gaps));
    m.depth = Math.max(m.depth,view.waterDepth);
    previous = current;
    return {view,slip,shift,samples:current,gaps};
  };
  function expectSettled(p: ReturnType<typeof draw>) {
    for (const gap of p.gaps) expect(Math.abs(gap),"each resting shoe reaches the tile").toBeLessThan(.015);
    const width = soleSeparation(i=>p.samples.get(i)!.p);
    expect(width,"resting feet remain apart").toBeGreaterThan(.5*restWidth);
    expect(width,"feet return beneath the hips").toBeLessThan(1.5*restWidth);
  }
  draw(); draw();
  return {input,draw,m,skin,expectSettled};
}

function expectFooting(m: Awaited<ReturnType<typeof walker>>["m"]) {
  expect(Math.min(...m.contacts)).toBeGreaterThan(100);
  expect(m.frame,"same touching vertex, one frame").toBeLessThan(.006);
  expect(m.stance,"same vertex, continuous stance").toBeLessThan(.015);
  expect(m.low,"shoe below a visible tile").toBeGreaterThan(-.012);
  expect(m.high,"at least one sole supports the body").toBeLessThan(.015);
  expect(m.lift,"the other shoe lifts to travel").toBeGreaterThan(.025);
  expect(m.lift,"swing stays at walking height").toBeLessThan(.12);
  expect(m.jump).toBeLessThan(.2);
  expect(m.rise).toBeLessThan(.15);
  expect(m.still,"the feet settle").toBeLessThan(.0001);
}

for (const clothing of ["unclothed","clothed"] as const) {
  it.each([0,4,12,24,36])(`keeps the running ${clothing} child grounded after %i walking frames`, async lead => {
    const {input,draw,m} = await walker("child",clothing);
    input("KeyD","keydown");
    for (let n=0;n<lead;n++) draw();
    input("ShiftLeft","keydown");
    for (let n=0;n<210;n++) draw();
    input("ShiftLeft","keyup"); input("KeyD","keyup");
    for (let n=0;n<75;n++) {
      const p=draw();
      if(n>65) m.still=Math.max(m.still,p.shift);
    }
    expect(m.depth).toBeCloseTo(.48,2);
    expect(m.penetration).toBeLessThan(.00001);
    expectFooting(m);
  });
  it.each([55,57,58,59,60,62,80,101,124,151,176])(`plants both ${clothing} child soles on releasing the ramp after %i frames`, async hold => {
    const {input,draw,m,expectSettled} = await walker("child",clothing);
    input("KeyD","keydown");
    let at = start.z;
    for (let i=0;i<hold;i++) at = draw().view.focus.z;
    if (hold===58) expect(at).toBeCloseTo(5.014176394,6);
    input("KeyD","keyup");
    let fourth: ReturnType<typeof draw> | undefined, fifth: typeof fourth;
    for (let idle=1;idle<=75;idle++) {
      const p = draw();
      expect(p.view.focus.z).toBe(at);
      if (idle===4) fourth=p;
      if (idle===5) fifth=p;
      if (idle===6) {
        expect(p.slip).toBeLessThan(.006);
        let contacts = 0;
        for (const [i,v] of p.samples) {
          const old=fourth!.samples.get(i)!;
          if (Math.abs(old.gap)<=.004 && Math.abs(fifth!.samples.get(i)!.gap)<=.004 && Math.abs(v.gap)<=.004) {
            contacts++;
            expect(xz(old.p,v.p)).toBeLessThan(.015);
          }
        }
        expect(contacts).toBeGreaterThan(0);
      }
      if (idle>65) m.still=Math.max(m.still,p.shift);
      if (idle===75) expectSettled(p);
    }
    input("KeyA","keydown");
    expect(draw().view.focus.z).toBeGreaterThan(at);
    for (let i=0;i<22;i++) draw();
    input("KeyA","keyup");
    expectFooting(m);
  });

  for (const age of ["child","adult"] as const) {
    it.each(["straight","west","east"])(`keeps the ${clothing} ${age} clear of the %s inner wall through a stop and reversal`, async approach => {
      const {input,draw,m,skin,expectSettled} = await walker(age,clothing);
      input("KeyD","keydown");
      const lateral = approach==="west" ? "KeyW" : "KeyS";
      let view;
      for (let i=1;i<=220;i++) {
        if (approach!=="straight" && i===(age==="child"?178:102)) input(lateral,"keydown");
        view=draw().view;
      }
      if (age==="child" && approach==="straight") expect(view!.focus.z).toBeCloseTo(3.170001,5);
      for (let i=0;i<30;i++) view=draw().view;
      if (approach!=="straight") input(lateral,"keyup");
      const held = {...view!.focus};
      input("KeyD","keyup");
      for (let i=0;i<75;i++) {
        const p=draw();
        expect(Math.abs(p.view.focus.z-held.z)).toBeLessThan(.002);
        if (i>65) m.still=Math.max(m.still,p.shift);
        if (i===74) expectSettled(p);
      }
      if (approach!=="straight") {
        const sign = approach==="west" ? 1 : -1, middleKey = sign===1 ? "KeyS" : "KeyW";
        input(middleKey,"keydown");
        for (let i=0;i<90 && sign*(start.x-view!.focus.x)>.016;i++) view=draw().view;
        input(middleKey,"keyup");
      }
      input("KeyA","keydown");
      for (let i=0;i<330 && view!.focus.z<5.9;i++) view=draw().view;
      input("KeyA","keyup");
      expect(m.nearestWall).toBeLessThan(.30);
      expect(skin.visible).toBe(true);
      expect(m.depth).toBeCloseTo(.48,2);
      expect(view!.focus.z).toBeGreaterThan(5.9);
      expect(view!.waterDepth).toBe(0);
      expect(view!.beacon).toBe(age==="child" ? "milk3" : null);
      expect(m.penetration,"toe beyond the actual north face").toBeLessThan(.00001);
      expect(m.sidePenetration,"toe beyond a side face").toBeLessThan(.00001);
      expectFooting(m);
    });
    it(`reverses the ${clothing} ${age} directly at the cold bath wall`,async () => {
      const {input,draw,m,expectSettled} = await walker(age,clothing);
      input("KeyD","keydown");
      let at = start.z;
      for (let i=0;i<218;i++) at = draw().view.focus.z;
      expect(at).toBeCloseTo(age==="child" ? 3.170001 : 3.270001,5);
      input("KeyD","keyup");
      input("KeyA","keydown");
      expect(draw().view.focus.z).toBeGreaterThan(at);
      for (let i=0;i<25;i++) draw();
      input("KeyA","keyup");
      for (let i=0;i<75;i++) {
        const p=draw();
        if (i>65) m.still=Math.max(m.still,p.shift);
        if (i===74) expectSettled(p);
      }
      expect(m.nearestWall).toBeLessThan(.30);
      expect(m.penetration).toBeLessThan(.00001);
      expect(m.sidePenetration).toBeLessThan(.00001);
      expectFooting(m);
    });
  }
}
