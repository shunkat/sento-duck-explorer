import { readFileSync } from "node:fs";
import { Mesh, SkinnedMesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";
import { CHILD_RUN_SPEED, RUN_SPEED, WALK_SPEED } from "../src/core/tuning";
import { LEVEL } from "../src/level/layout";
import { SAUNA_ROUTE, SAUNA_TIERS, saunaFloor } from "../src/level/sauna";
import { bathFooting } from "../src/sim/bathing";
import { deriveView } from "../src/view/deriveView";
import { ModelLibrary } from "../src/view/models";
import { FacingTracker } from "../src/view/shoulder";
import { startGameEntry, startRigEntry } from "./helpers/rigEntry";
import { Sim } from "./helpers/sim";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** Follow the same heel and toe vertices throughout a cycle. */
function soleEnds(mesh: Mesh, indices: number[]) {
  const pos = mesh.geometry.getAttribute("position");
  const heel = indices.reduce((a,b)=>pos.getZ(a)<pos.getZ(b)?a:b);
  const toe = indices.reduce((a,b)=>pos.getZ(a)>pos.getZ(b)?a:b);
  return () => {
    const point = (i: number) => mesh.localToWorld(mesh.getVertexPosition(i,new Vector3()));
    const h = point(heel), t = point(toe);
    return {heel:h.y, toe:t.y, tilt:t.y-h.y};
  };
}

for (const age of ["child","adult"] as const) for (const outfit of ["clothed","unclothed"] as const) {
  it(`rolls the ${outfit} ${age}'s shoe through heel, sole and toe at the game's walk speed`, async () => {
    const {root,frame,input} = await startRigEntry(age,s=>{
      Object.assign(s.player,{pos:{x:4,z:9.4},zone:"bath",clothing:outfit,towel:"head"});
    });
    const skin = root.getObjectByName(outfit==="clothed" ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
    const indices = Array.from({length:skin.geometry.attributes.position!.count},(_,i)=>i).filter(i=>{
      const p=root.worldToLocal(skin.localToWorld(skin.getVertexPosition(i,new Vector3())));
      return p.x < -.03 && p.y < .013;
    });
    const shoe = soleEnds(skin,indices);
    const joint=(name:string)=>root.worldToLocal(root.getObjectByName(name)!.getWorldPosition(new Vector3()));
    const chest = () => joint("upper_arm_l").sub(joint("upper_arm_r"));
    frame(); frame();
    const rest=shoe(),restY=root.position.y;
    const faceVertex = (i: number) => skin.localToWorld(skin.getVertexPosition(i,new Vector3()));
    const face = Array.from({length:skin.geometry.attributes.position!.count},(_,i)=>({
      i, p:root.worldToLocal(faceVertex(i)),
    })).filter(({p})=>p.y>(age==="child"?1.2:1.7)*.8);
    const left=face.reduce((a,b)=>a.p.x<b.p.x?a:b).i;
    const right=face.reduce((a,b)=>a.p.x>b.p.x?a:b).i;
    const crown=face.reduce((a,b)=>a.p.y>b.p.y?a:b).i;
    const faceEdges = () => {
      const a=faceVertex(left), b=faceVertex(right), c=faceVertex(crown);
      return [a.distanceTo(b),b.distanceTo(c),c.distanceTo(a)];
    };
    const restFace=faceEdges(), chestWidth=chest().length();
    const legs = () => [joint("thigh_r").distanceTo(joint("shin_r")),joint("shin_r").distanceTo(joint("foot_r"))];
    const lengths=legs();
    const start=joint("head");
    let priorHeight=restY+start.y, headStep=0, peakDrop=0, twist=0, opposition=0;
    let stage=0, cycles=0;
    const first=frame().focus.x;
    input("KeyS","keydown");
    for(let n=0;n<85;n++){
      const view=frame();
      root.updateWorldMatrix(true,false);
      root.updateMatrixWorld(true);
      const head=root.position.y+joint("head").y;
      headStep=Math.max(headStep,Math.abs(head-priorHeight));
      priorHeight=head;peakDrop=Math.max(peakDrop,restY-root.position.y);
      if(n===84)expect(view.focus.x-first).toBeCloseTo(85*WALK_SPEED[age]/60,4);
      if(n<24)continue;
      const foot=shoe(),tilt=foot.tilt-rest.tilt;
      faceEdges().forEach((edge,i)=>expect(edge).toBeCloseTo(restFace[i]!,5));
      expect(chest().length()).toBeCloseTo(chestWidth,5);
      if(stage===0 && tilt>.009 && foot.heel<rest.heel+.01)stage=1;
      else if(stage===1 && Math.abs(tilt)<.003 && foot.heel<rest.heel+.01)stage=2;
      else if(stage===2 && tilt<-.012 && foot.toe<rest.toe+.01){cycles++;stage=0;}
      twist=Math.max(twist,Math.abs(Math.atan2(chest().z,chest().x)));
      opposition+=(joint("foot_l").z-joint("foot_r").z)*joint("socket_hand_r").z;
      legs().forEach((length,i)=>expect(length).toBeCloseTo(lengths[i]!,5));
    }
    expect(cycles).toBeGreaterThan(0);
    expect(twist).toBeGreaterThan(.02);expect(twist).toBeLessThan(.15);
    expect(opposition).toBeGreaterThan(0);
    expect(headStep).toBeLessThan(.06);
    expect(peakDrop).toBeLessThan(age==="child" ? .09 : .12);
  });
}

it.each(["child","adult"] as const)("lengthens the %s's steps and increases their frequency on Shift",async age=>{
  const {root,input,frame}=await startRigEntry(age,s=>{
    Object.assign(s.player,{pos:{x:3.4,z:9.4},zone:"bath",towel:"head"});
  });
  frame();frame();
  const ankles=["foot_l","foot_r"].map(name=>root.getObjectByName(name)!);
  const phase=()=>ankles.map(a=>root.worldToLocal(a.getWorldPosition(new Vector3())).z);
  function sample(){
    const crossings:{frame:number,x:number}[]=[];
    let sign=0;
    for(let n=0;n<60;n++){
      const {focus}=frame();
      const [left,right]=phase();
      const next=Math.sign(left!-right!);
      if(n>=14 && sign!==next)crossings.push({frame:n,x:focus.x});
      sign=next;
    }
    expect(crossings.length).toBeGreaterThanOrEqual(2);
    const first=crossings[0]!,last=crossings[crossings.length-1]!,steps=crossings.length-1;
    const seconds=(last.frame-first.frame)/60, distance=last.x-first.x;
    return {speed:distance/seconds,length:distance/steps,frequency:steps/seconds};
  }
  input("KeyS","keydown");
  for(let n=0;n<30;n++)frame();
  const walk=sample();
  input("ShiftLeft","keydown");
  const run=sample();
  expect(walk.speed).toBeCloseTo(WALK_SPEED[age],4);
  expect(run.speed).toBeCloseTo(age==="child"?CHILD_RUN_SPEED:RUN_SPEED,4);
  expect(run.length).toBeGreaterThan(walk.length);
  expect(run.frequency).toBeGreaterThan(walk.frequency);
});

it("keeps the guardian's leg lengths and rolls the actual mesh through the latch stop and escort",async()=>{
  const {scene}=await startGameEntry(()=>{});
  const loader=new GLTFLoader().register(()=>({name:"skip_texture",loadTexture:async()=>new Texture()}));
  const lib=new ModelLibrary(loader);
  const bytes=readFileSync(new URL("../public/models/npc_bath_standing.glb",import.meta.url));
  await lib.parse("npc_bath_standing",bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer);
  scene.useModels(lib);
  let skin!:SkinnedMesh;
  (scene as unknown as {guardianModel:Mesh}).guardianModel.traverse(o=>{if(o instanceof SkinnedMesh)skin=o;});
  expect(skin).toBeInstanceOf(SkinnedMesh);
  const pos=skin.geometry.attributes.position!;
  const right=Array.from({length:pos.count},(_,i)=>i).filter(i=>pos.getX(i)<0 && pos.getY(i)<.05);
  const shoe=soleEnds(skin,right),rest=shoe().tilt;
  const sim=new Sim(),facing=new FacingTracker();
  Object.assign(sim.state.player,{stage:"child",wet:"wet",towel:"head",pos:{...LEVEL.waypoints.gateIn},zone:"kids_room"});
  sim.state.milk.milk1=sim.state.milk.milk2="collected";
  const step=sim.step.bind(sim);
  let n=0, high=0,low=0, maxLengthError=0;
  const [thigh,knee,ankle]=["thigh_r","shin_r","foot_r"].map(k=>skin.getObjectByName(k)!);
  const lengths=()=>[thigh!.position.distanceTo(knee!.position),knee!.position.distanceTo(ankle!.position)];
  const stored=lengths();
  sim.step=input=>{
    const events=step(input);
    scene.positionCharacters(deriveView(sim.state,LEVEL),n++/60,facing);
    const tilt=shoe().tilt-rest;high=Math.max(high,tilt);low=Math.min(low,tilt);
    lengths().forEach((v,i)=>{maxLengthError=Math.max(maxLengthError,Math.abs(v-stored[i]!));});
    return events;
  };
  sim.idle(265);expect(sim.state.guardian.pos).toEqual(LEVEL.guardianPath[3]);
  expect(sim.press("interact")).toContainEqual({kind:"guardianJoined"});
  sim.idle(298);expect(sim.state.guardian.pos).toEqual(LEVEL.guardianPath[6]);
  expect(high).toBeGreaterThan(.012);expect(low).toBeLessThan(-.02);
  expect(maxLengthError).toBeLessThan(.0001);
});

for (const age of ["child","adult"] as const) for (const clothing of ["clothed","unclothed"] as const) {
  it(`supports the ${clothing} ${age}'s actual soles going up and down all six sauna levels`, async () => {
    const sim = new Sim();
    Object.assign(sim.state.player, {stage:age, clothing, pos:{...LEVEL.waypoints.saunaIn},
      zone:"sauna_entry", wet:"dry", towel:"head"});
    sim.state.milk.milk1 = sim.state.milk.milk2 = "collected";
    if (age === "adult") sim.state.milk.milk3 = sim.state.milk.milk4 = "collected";
    sim.state.guardian.escortRequested = true;
    const {root,scene} = await startRigEntry(age,()=>{});
    const mesh = root.getObjectByName(clothing === "clothed" ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
    const point = new Vector3();
    const world = (i: number) => mesh.localToWorld(mesh.getVertexPosition(i,point));
    const sole = Array.from({length:mesh.geometry.attributes.position!.count},(_,i)=>i)
      .filter(i=>root.worldToLocal(world(i)).y < .028);
    const ground = (x: number,z: number) => (saunaFloor({x,z}) ?? bathFooting(LEVEL,{x,z})).ground;
    const facing = new FacingTracker(), levels = new Set<number>();
    const step = sim.step.bind(sim);
    let frame = 0, highest = -Infinity, lowest = Infinity;
    sim.step = input => {
      const events = step(input);
      const view = deriveView(sim.state,LEVEL);
      facing.update(view);
      scene.positionCharacters(view,frame++/60,facing);
      root.updateWorldMatrix(true,false);
      root.updateMatrixWorld(true);
      let gap = Infinity;
      for (const i of sole) {
        const p = world(i);
        gap = Math.min(gap,p.y-ground(p.x,p.z));
      }
      highest = Math.max(highest,gap);
      lowest = Math.min(lowest,gap);
      levels.add(ground(sim.pos().x,sim.pos().z));
      return events;
    };
    const stairs = SAUNA_ROUTE.slice(0,4);
    sim.walk(stairs);
    sim.walk([...stairs].reverse());
    sim.walk([LEVEL.waypoints.saunaIn]);
    expect(SAUNA_TIERS.every(tier => levels.has(tier.floorY))).toBe(true);
    expect(highest).toBeLessThan(.015);
    expect(lowest).toBeGreaterThan(-.012);
  });
}
