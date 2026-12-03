import { Quaternion, SkinnedMesh, Vector3 } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { LEVEL } from "../src/level/layout";
import { bathFooting, plungeAccess } from "../src/sim/bathing";
import { startRigEntry } from "./helpers/rigEntry";
import { SoleTravel } from "./helpers/soleTravel";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

for (const bath of ["main","plunge"] as const) for (const clothing of ["unclothed","clothed"] as const) {
  it.each([0,.22,.42,.64])(`walks the ${clothing} adult into and out of the ${bath} bath with %s m of extra run-up`, async extra => {
    const sign = bath==="main" ? 1 : -1;
    const start = {x:bath==="main" ? 7.35 : 11.10, z:(bath==="main" ? 3.35 : 6.33)-sign*extra};
    const {root,input,frame} = await startRigEntry("adult",s => {
      Object.assign(s.player,{clothing,towel:"held",wet:"dry",zone:"bath",pos:start});
    });
    const mesh = root.getObjectByName(clothing==="clothed" ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
    const vertex = (i: number) => mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld);
    const rest = Array.from({length:mesh.geometry.attributes.position!.count},(_,i)=>root.worldToLocal(vertex(i)));
    const soles = [-1,1].map(side => {
      const ids=rest.flatMap((p,i)=>p.x*side>.03 && p.y<.013 ? [i] : []);
      expect(ids.length).toBeGreaterThan(4);
      const toe=ids.reduce((a,b)=>rest[a]!.z>rest[b]!.z?a:b);
      const heel=ids.reduce((a,b)=>rest[a]!.z<rest[b]!.z?a:b);
      return {ids,toe:ids.indexOf(toe),heel:ids.indexOf(heel),support:new SoleTravel()};
    });
    const up = new Vector3(0,1,0);
    let previous: { points: Vector3[]; heading: Vector3 }[] | undefined;
    let oldHeading: Vector3 | undefined;
    let peakXZ = 0, peakY = 0, peakYaw = 0, peakBodyYaw = 0;
    let minGround = Infinity, maxGround = -Infinity;
    let lifted = 0, exchanges = 0, lastSupport = -1;
    let drySwaps = 0, wetSwaps = 0, dryGrounded = 0, drySlopeFrames = 0, dryEdgeFrames = 0;
    let entering = true, entered = false, dryExitZ: number | undefined;
    let previousGaps: number[] = [];
    let wasWet = false, crossings = 0, dryContacts = 0;
    let firstDryStep: number | undefined, lastDryStep: number | undefined;
    const step = () => {
      const view = frame();
      root.updateWorldMatrix(true,false);
      root.updateMatrixWorld(true);
      const body = new Vector3(0,0,1).applyQuaternion(root.getWorldQuaternion(new Quaternion()));
      if (oldHeading) peakBodyYaw = Math.max(peakBodyYaw,body.angleTo(oldHeading));
      oldHeading = body;
      const floor = bathFooting(LEVEL,view.focus);
      const dry = floor.depth === 0 && floor.grade === 0 && Math.abs(floor.ground) < .001;
      if (floor.depth > .20) entered = true;
      if (!entering && entered && dry) dryExitZ ??= view.focus.z;

      let uneven = false;
      const gaps: number[] = [];
      const current=soles.map(({ids,toe,heel,support},side)=>{
        const points = ids.map(vertex);
        const gap = Math.min(...points.map(p => {
          const ground = bathFooting(LEVEL,p).ground;
          if (Math.abs(ground-floor.ground) > .005) uneven = true;
          return p.y-ground;
        }));
        gaps.push(gap);
        const heading = points[toe]!.clone().sub(points[heel]!).projectOnPlane(up).normalize();
        const prior = previous?.[side];
        if (prior) {
          for (const [i,p] of points.entries()) {
            const q = prior.points[i]!;
            peakXZ = Math.max(peakXZ,Math.hypot(p.x-q.x,p.z-q.z));
            peakY = Math.max(peakY,Math.abs(p.y-q.y));
          }
          peakYaw = Math.max(peakYaw,heading.angleTo(prior.heading));
        }
        // Measure both feet independently, including double support and dry frames.
        support.record(Math.abs(gap)<.004 ? side : -1,points);
        if (dry && Math.abs(gap)<.004) dryGrounded++;
        if (gap>.016) lifted++;
        return {points,heading};
      });
      const support = gaps[0]!+.012 < gaps[1]! ? 0 : gaps[1]!+.012 < gaps[0]! ? 1 : -1;
      if (support >= 0 && support !== lastSupport) {
        exchanges++;
        if (dry) drySwaps++;
        if (floor.depth > .20) wetSwaps++;
        lastSupport = support;
        if (dryExitZ !== undefined && Math.abs(view.focus.z-dryExitZ) > .75) {
          firstDryStep ??= view.focus.z;
          lastDryStep = view.focus.z;
          dryContacts++;
        }
      }
      minGround = Math.min(minGround,...gaps);
      maxGround = Math.max(maxGround,Math.min(...gaps));
      if (floor.depth === 0 && floor.grade > 0) drySlopeFrames++;
      if (floor.depth === 0 && uneven) dryEdgeFrames++;
      if ((floor.depth > 0) !== wasWet) {
        crossings++;
        expect(gaps.some((gap,i)=>Math.abs(gap)<.004 && Math.abs(previousGaps[i]!)<.004),
          "a sole stays planted when the center crosses the waterline").toBe(true);
      }
      wasWet = floor.depth > 0;
      previous = current;
      previousGaps = gaps;
      return view;
    };
    let view=step(); step();
    const towards=sign>0?"KeyA":"KeyD", away=sign>0?"KeyD":"KeyA";
    const walkTo = (key:string, z:number, direction:number) => {
      input(key,"keydown");
      for(let i=0;i<260 && direction*(z-view.focus.z)>0;i++) view=step();
      input(key,"keyup");
      expect(Math.abs(view.focus.z-z)).toBeLessThan(.05);
    };
    walkTo(towards,bath==="main"?7.50:plungeAccess(LEVEL).inside-.20,sign);
    expect(view.waterDepth).toBeCloseTo(bath==="main"?.262:.480,3);
    expect(oldHeading!.z*sign).toBeGreaterThan(.99);
    entering=false;
    // Reverse on consecutive frames. Half the routes also stop underwater and restart.
    if (extra===.22 || extra===.64) {
      input(away,"keydown"); for(let i=0;i<7;i++) view=step(); input(away,"keyup");
      const stop={...view.focus}; for(let i=0;i<74;i++) view=step();
      expect(view.focus).toEqual(stop);
      const stopped=previous!; view=step();
      const idleShift=Math.max(...previous!.flatMap((f,j)=>f.points.map((p,i)=>p.distanceTo(stopped[j]!.points[i]!))));
      expect(idleShift).toBeLessThan(.0001);
    }
    walkTo(away,bath==="main" ? 2.75 : 7.55,-sign);
    expect(entered && mesh.visible).toBe(true);
    expect(dryExitZ).toBeDefined();
    expect((dryExitZ!-view.focus.z)*sign).toBeGreaterThan(1.5);
    expect(oldHeading!.z*-sign).toBeGreaterThan(.99);
    expect(crossings).toBe(2);
    expect(dryContacts).toBeGreaterThanOrEqual(2);
    // One alternating footfall per half stride, back at full adult walking pace.
    const dryStep=Math.abs(lastDryStep!-firstDryStep!)/(dryContacts-1);
    expect(dryStep).toBeGreaterThan(.65); expect(dryStep).toBeLessThan(.86);
    expect(peakBodyYaw).toBeLessThan(.14);
    expect(dryGrounded).toBeGreaterThan(60);
    expect(lifted).toBeGreaterThan(70);
    expect(exchanges).toBeGreaterThan(7);
    expect(drySwaps).toBeGreaterThan(3);
    expect(wetSwaps).toBeGreaterThan(1);
    expect(dryEdgeFrames,"a foot reaches the bank while the hips are still dry").toBeGreaterThan(1);
    if (bath === "plunge") expect(drySlopeFrames).toBeGreaterThan(10);
    for(const {support} of soles) {
      expect(support.frames).toBeGreaterThan(90);
      expect(support.frameMax,"grounded frame").toBeLessThan(.006);
      expect(support.stanceMax,"unbroken stance").toBeLessThan(.015);
    }
    // Even the swing foot must travel through the space between poses.
    expect(peakXZ).toBeLessThan(.20);
    expect(peakY).toBeLessThan(.12);
    expect(peakYaw).toBeLessThan(.30);
    expect(minGround).toBeGreaterThan(-.012);
    expect(maxGround).toBeLessThan(.015);
  });
}
