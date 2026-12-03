import { SkinnedMesh, Vector3 } from "three";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { LEVEL } from "../src/level/layout";
import { BODY_HEIGHT } from "../src/view/deriveView";
import { bathFooting } from "../src/sim/bathing";
import { startRigEntry } from "./helpers/rigEntry";
import { loadBathTiles } from "./helpers/bathTiles";

let tileHeight: Awaited<ReturnType<typeof loadBathTiles>>["height"];
beforeAll(async () => { tileHeight = (await loadBathTiles()).height; });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const xz = (a: Vector3,b: Vector3) => Math.hypot(a.x-b.x,a.z-b.z);
interface Stop {
  bath: "main" | "plunge";
  hold: number;
  z?: number;
  swingSide?: number;
  idleFrame?: number;
}
const reportedStops: Stop[] = [
  { bath:"plunge", hold:15, z:5.65325, swingSide:0 },
  { bath:"main", hold:31, z:4.68010, swingSide:1 },
  { bath:"main", hold:67, z:5.85237, swingSide:1 },
  { bath:"plunge", hold:60, z:4.09253, idleFrame:31 },
  { bath:"plunge", hold:104, z:3.35717, idleFrame:20 },
];
const stops: Stop[] = reportedStops.flatMap(stop => [
  { bath: stop.bath, hold: stop.hold-1 }, stop, { bath: stop.bath, hold: stop.hold+1 },
]);
// Sample stops where the long shoe straddles the dry edging and the sloped tile.
for (const hold of [48,54,57,63,72,75]) stops.push({ bath:"main", hold });

for (const clothing of ["unclothed","clothed"] as const) {
  it.each(stops)(`lands and rests the ${clothing} adult on the $bath tiles after $hold walking frames`, async ({bath,hold,swingSide,idleFrame,z}) => {
    const plunge = bath === "plunge", key = plunge ? "KeyD" : "KeyA";
    const start = plunge ? {x:11.10307,z:6.27825} : {x:7.34377,z:3.38844};
    const {root,input,frame} = await startRigEntry("adult",s => {
      Object.assign(s.player,{pos:start,zone:"bath",clothing,wet:"dry",towel:"held"});
    });
    const skin = root.getObjectByName(clothing==="clothed" ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
    const vertex = (i: number) => skin.getVertexPosition(i,new Vector3()).applyMatrix4(skin.matrixWorld);
    const local = Array.from({length:skin.geometry.getAttribute("position").count},(_,i)=>root.worldToLocal(vertex(i)));
    const ankles = ["foot_r","foot_l"].map(name => root.getObjectByName(name)!);
    const home = ankles.map(joint=>root.worldToLocal(joint.getWorldPosition(new Vector3())));
    const indices = home.map(ankle=>local.flatMap((p,i)=>p.x*Math.sign(ankle.x)>.03 && p.y<.028 ? [i] : []));
    const hips = root.getObjectByName("hips")!;
    const pose = () => {
      const view = frame();
      root.updateWorldMatrix(true,false);
      root.updateMatrixWorld(true);
      const soles = indices.map(ids=>ids.map(i=>{
        const p = vertex(i);
        return {p,gap:p.y-tileHeight(p)};
      }));
      return {soles,view,hips:hips.getWorldPosition(new Vector3())};
    };
    expect(indices.every(ids=>ids.length>40)).toBe(true);
    pose();
    let previous = pose();
    const anchors = indices.map(ids=>ids.map((): Vector3|undefined=>undefined));
    const contactFrames = indices.map(ids=>ids.map(()=>0));
    let contactFrame = 0, contactStance = 0, contactPairs = 0;
    let maxXZ = 0, maxY = 0, stoppedXZ = 0, stoppedY = 0, hipRise = 0, footSpread = 0;
    let maxRestMotion = 0, maxBodyDrift = 0, lowest = Infinity, highestSupport = -Infinity;
    let lastFootMove = 0;
    let stoppedAt: ReturnType<typeof pose> | undefined;
    const step = (idle: number) => {
      const current = pose();
      let contact = 0, pairs = 0;
      const footXZ = [0,0], footY = [0,0], gaps = [Infinity,Infinity];
      for (const [side,foot] of current.soles.entries()) {
        for (const [j,{p,gap}] of foot.entries()) {
          const prev = previous.soles[side]![j]!, dxz = xz(p,prev.p);
          footXZ[side] = Math.max(footXZ[side]!,dxz);
          footY[side] = Math.max(footY[side]!,Math.abs(p.y-prev.p.y));
          gaps[side] = Math.min(gaps[side]!,gap);
          const origins = anchors[side]!;
          if (Math.abs(gap) <= .004) {
            contactFrames[side]![j] = contactFrames[side]![j]!+1;
            if (Math.abs(prev.gap) <= .004) {
              origins[j] ??= prev.p;
              contact = Math.max(contact,dxz);
              contactStance = Math.max(contactStance,xz(p,origins[j]!));
              pairs++;
            } else origins[j] = p;
          } else {
            origins[j] = undefined;
            contactFrames[side]![j] = 0;
          }
        }
      }
      const horizontal = Math.max(...footXZ), vertical = Math.max(...footY);
      maxXZ = Math.max(maxXZ,horizontal); maxY = Math.max(maxY,vertical);
      contactFrame = Math.max(contactFrame,contact); contactPairs += pairs;
      lowest = Math.min(lowest,...gaps); highestSupport = Math.max(highestSupport,Math.min(...gaps));
      footSpread = Math.max(footSpread,xz(ankles[0]!.getWorldPosition(new Vector3()),ankles[1]!.getWorldPosition(new Vector3())));
      if (idle > 0) {
        const stopped = stoppedAt!;
        maxBodyDrift = Math.max(maxBodyDrift,xz(current.hips,stopped.hips),
          Math.hypot(current.view.focus.x-stopped.view.focus.x,current.view.focus.z-stopped.view.focus.z),
          Math.abs(current.view.focus.y-stopped.view.focus.y));
        hipRise = Math.max(hipRise,Math.abs(current.hips.y-previous.hips.y));
        stoppedXZ = Math.max(stoppedXZ,horizontal); stoppedY = Math.max(stoppedY,vertical);
        if (Math.max(horizontal,vertical)>.0001) lastFootMove=idle;
        if (idle >= 65) maxRestMotion = Math.max(maxRestMotion,horizontal,vertical);
        if (idle === 4 && swingSide !== undefined) {
          expect(footXZ[swingSide],"raised shoe on the fourth released frame").toBeLessThan(.09);
          expect(footXZ[1-swingSide],"the other shoe stays planted").toBeLessThan(.006);
        }
        if (idle === idleFrame) {
          expect(pairs,"same vertices on tile across the late frame").toBeGreaterThan(0);
          expect(contact,"late shift while on the tile").toBeLessThan(.006);
        }
      }
      previous = current;
      return current;
    };
    input(key,"keydown");
    for (let i=0;i<hold;i++) step(0);
    stoppedAt = previous;
    if (z !== undefined) expect(stoppedAt.view.focus.z).toBeCloseTo(z,4);
    const floor = bathFooting(LEVEL,stoppedAt.view.focus);
    expect(stoppedAt.view.focus.y).toBeCloseTo(floor.ground+BODY_HEIGHT.adult/2,6);
    input(key,"keyup");
    for (let i=1;i<=90;i++) step(i);
    // Each shoe keeps at least one identical contact vertex from the final
    // moving frame through quiet standing, whenever that landing happens.
    for (const counts of contactFrames) expect(Math.max(...counts)).toBeGreaterThanOrEqual(91-lastFootMove);
    const homeError = Math.max(...ankles.map((ankle,i)=>xz(root.worldToLocal(ankle.getWorldPosition(new Vector3())),home[i]!)));
    const settledGaps = previous.soles.map(foot=>Math.min(...foot.map(v=>Math.abs(v.gap))));
    const restAnkles = ankles.map(a=>a.getWorldPosition(new Vector3()));
    const away = plunge ? "KeyA" : "KeyD";
    input(away,"keydown");
    const first = step(0);
    for (let i=1;i<16;i++) step(0);
    input(away,"keyup");
    const direction = plunge ? 1 : -1;
    const restart = direction*(first.view.focus.z-stoppedAt.view.focus.z);
    const distance = direction*(previous.view.focus.z-stoppedAt.view.focus.z);
    const resumedFoot = Math.max(...ankles.map((a,i)=>xz(a.getWorldPosition(new Vector3()),restAnkles[i]!)));
    if (plunge && (hold === 60 || hold === 104)) {
      const at = stoppedAt.view.focus;
      expect(tileHeight(new Vector3(at.x,0,at.z))).toBeCloseTo(hold===60 ? .602 : .095,4);
      expect(Math.max(...settledGaps),"both resting soles meet the visible tile").toBeLessThan(.004);
    }
    expect(skin.visible).toBe(true);
    expect(maxBodyDrift,"the body stops on key release").toBeLessThan(.00001);
    expect(contactPairs).toBeGreaterThan(1000);
    expect(contactFrame,"one frame of the same sole vertex touching tile").toBeLessThan(.006);
    expect(contactStance,"a continuous stance on that tile").toBeLessThan(.015);
    expect(maxXZ).toBeLessThan(.20);
    expect(maxY).toBeLessThan(.15);
    expect(stoppedXZ).toBeLessThan(.12);
    expect(stoppedY).toBeLessThan(.12);
    expect(hipRise).toBeLessThan(.10);
    expect(lowest).toBeGreaterThan(-.012);
    expect(highestSupport).toBeLessThan(.015);
    expect(footSpread).toBeLessThan(1.05);
    expect(homeError,"both ankles finish under the hips").toBeLessThan(.01);
    expect(lastFootMove,"both feet settle within a second").toBeLessThan(60);
    expect(maxRestMotion).toBeLessThan(.0001);
    expect(restart,"movement on the first new key frame").toBeGreaterThan(.008);
    expect(distance).toBeGreaterThan(.15);
    expect(resumedFoot,"the feet also respond to the new key").toBeGreaterThan(.10);
  });
}
