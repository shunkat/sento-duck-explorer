import { readFileSync } from "node:fs";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createInitialState } from "../src/core/initialState";
import { LEVEL } from "../src/level/layout";
import { SAUNA_NPC_ANCHORS } from "../src/level/sauna";
import { containsPoint } from "../src/sim/geometry";
import { wallsFor } from "../src/sim/movement";
import { BATH_VISITORS } from "../src/level/visitors";
import { deriveView } from "../src/view/deriveView";
import { ENVIRONMENT_MODEL_URLS } from "../src/view/modelEntry";
import { ModelLibrary } from "../src/view/models";
import { ACTIVITIES, type ActivityId } from "../src/view/npcActivity";
import { GameScene } from "../src/view/scene";
import { FacingTracker } from "../src/view/shoulder";
import { isSauna, zoneAt } from "../src/sim/zones";
import { SoleTravel } from "./helpers/soleTravel";
import { Sim } from "./helpers/sim";
import { cottonGrip, cottonVertices } from "./helpers/rigAssets";

vi.mock("three",async () => {
  const real=await vi.importActual<typeof import("three")>("three");
  return {...real,WebGLRenderer:class {domElement={};setPixelRatio(){} render(){} }};
});
const state = createInitialState(LEVEL);
const facing = new FacingTracker();
let game: GameScene;
const actors: {id:ActivityId,mesh:THREE.Mesh}[]=[];
const draw = (time:number) => game.positionCharacters(deriveView(state,LEVEL),time,facing);

beforeAll(async () => {
  vi.stubGlobal("window",{devicePixelRatio:1});
  vi.stubGlobal("document",{createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})});
  const lib=new ModelLibrary(new GLTFLoader().register(()=>({name:"no_bitmap",loadTexture:async()=>new THREE.Texture()})));
  for (const [id,url] of Object.entries(ENVIRONMENT_MODEL_URLS)) {
    const bytes=readFileSync(new URL(`../public/${url}`,import.meta.url));
    await lib.parse(id,bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer);
  }
  game=new GameScene({appendChild(){}} as unknown as HTMLElement,LEVEL);
  game.useModels(lib); draw(0);
  const {scene,guardianModel}=game as unknown as {scene:THREE.Scene,guardianModel:THREE.Object3D};
  const add=(id:ActivityId,root:THREE.Object3D) => {
    const meshes:THREE.Mesh[]=[];
    root.traverse(o=>{if(o instanceof THREE.Mesh && o.morphTargetInfluences?.length) meshes.push(o);});
    expect(meshes,id).toHaveLength(1);
    actors.push({id,mesh:meshes[0]!});
  };
  for (const [index,id] of ["seat0","seat1","stretch","seat3","seat4","seat5","staff"].entries()) {
    const suffix=index===6?"staff":String(index);
    for(const detail of ["high","far"]) add(id as ActivityId,scene.getObjectByName(`npc_${detail}_${suffix}`)!);
  }
  for (const {id} of BATH_VISITORS) {
    const anchor=scene.getObjectByName(`bath_visitor_${id}`)!;
    for(const detail of ["high","far"]) add(id,anchor.getObjectByName(`visitor_${detail}`)!);
  }
  add("guardian",guardianModel);
  // All copies have private morph targets; the assets in the loader remain at rest.
  for(const id of ["sento_environment","npc_bath_standing","npc_seated_lod_far"])
    lib.get(id)!.root.traverse(n=>{if(n instanceof THREE.Mesh) expect(n.geometry.morphAttributes.position).toBeUndefined();});
});
afterAll(()=>vi.unstubAllGlobals());

function handVertices(mesh:THREE.Mesh,id:ActivityId) {
  const pos=mesh.geometry.getAttribute("position"), uv=mesh.geometry.getAttribute("uv");
  const tile=id==="stretch"?.1875:.375;
  return Array.from({length:pos.count},(_,i)=>i).filter(i=>pos.getX(i)<0 && pos.getY(i)<.87 && Math.abs(uv.getX(i)-tile)<.002);
}
it("animates the hands and upper body of all twelve authored visitors, independently, with planted feet at rest",()=>{
  expect(new Set(actors.map(a=>a.id)).size).toBe(12);
  expect(actors).toHaveLength(23); // Eleven near/far pairs and the single guardian.
  const phaseSignatures = new Map<ActivityId,string>();
  for (const {id,mesh} of actors) {
    const hand=handVertices(mesh,id);
    expect(hand.length,id).toBeGreaterThan(3);
    const p=mesh.geometry.getAttribute("position");
    const samples=(indices:number[])=>indices.map(i=>mesh.getVertexPosition(i,new THREE.Vector3()));
    const head=Array.from({length:p.count},(_,i)=>i).filter(i=>p.getY(i)>(id.startsWith("seat")?1.2:1.45));
    const feet=Array.from({length:p.count},(_,i)=>i).filter(i=>p.getY(i)<.12);
    draw(0);
    const atStart=samples([...hand,...head,...feet]);
    let maxHand=0,maxHead=0,maxFeet=0;
    const signature: number[]=[];
    for(const time of [1,2.5,4.2,6.4]) {
      draw(time); signature.push(Math.round(mesh.morphTargetInfluences![1]!*1000));
      const now=samples([...hand,...head,...feet]);
      now.forEach((v,i)=>{
        const delta=v.distanceTo(atStart[i]!);
        if (i<hand.length) maxHand=Math.max(maxHand,delta);
        else if (i<hand.length+head.length) maxHead=Math.max(maxHead,delta);
        else maxFeet=Math.max(maxFeet,delta);
      });
    }
    expect(maxHand,id).toBeGreaterThan(.019);
    expect(maxHead,id).toBeGreaterThan(.006);
    expect(maxFeet,id).toBeLessThan(.001);
    const sig=signature.join(",");
    if(phaseSignatures.has(id)) expect(sig,id).toBe(phaseSignatures.get(id));
    phaseSignatures.set(id,sig);
  }
  expect(new Set(phaseSignatures.values()).size).toBe(12);
});

it("keeps the washing and drying cotton on the working hand and against the front of the real body",()=>{
  for(const {id,mesh} of actors.filter(a=>a.id==="washing" || a.id==="bench" || a.id==="staff")) {
    const prop=mesh.getObjectByName(id==="staff"?"hand_ticket":"hand_cloth")!;
    const hand=handVertices(mesh,id), pos=mesh.geometry.getAttribute("position"), ix=mesh.geometry.index!;
    const ray=new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,0,-1)), hit=new THREE.Vector3();
    const ids:[number,number,number][]=[];
    for(let j=0;j<ix.count;j+=3) {
      const tri:[number,number,number]=[ix.getX(j),ix.getX(j+1),ix.getX(j+2)];
      if(tri.every(i=>pos.getX(i)>-.155 && pos.getY(i)>.73 && pos.getY(i)<1.4)) ids.push(tri);
    }
    for(let frame=0;frame<=12;frame++) {
      draw(frame/12*ACTIVITIES[id].cycle);
      const grip=prop.position;
      expect(Math.min(...hand.map(i=>mesh.getVertexPosition(i,new THREE.Vector3()).distanceTo(grip))),id+" grip").toBeLessThan(.071);
      if(id==="staff") continue;
      const points=Array.from({length:pos.count},(_,i)=>mesh.getVertexPosition(i,new THREE.Vector3()));
      const gaps:number[]=[];
      for(const dx of [-.048,0,.048]) for(const dy of [-.095,-.045,.008]) {
        ray.origin.set(grip.x+dx,grip.y+dy,1);
        let front=-Infinity;
        for(const [a,b,c] of ids) if(ray.intersectTriangle(points[a]!,points[b]!,points[c]!,false,hit)) front=Math.max(front,hit.z);
        if(Number.isFinite(front)) gaps.push(grip.z-.0095-front);
      }
      expect(gaps.length,id).toBeGreaterThan(0);
      const contact=Math.min(...gaps);
      expect(contact,id+" cloth gap").toBeLessThan(.015);
      expect(contact,id+" cloth penetration").toBeGreaterThan(-.015);
    }
  }
});

// Find four points on the authored skin from inside each elbow section. Keep
// their triangle coordinates so the same skin is measured as the arm turns.
function elbowSections(body: THREE.Mesh) {
  const rest = new THREE.Mesh(body.geometry, new THREE.MeshBasicMaterial({side: THREE.DoubleSide}));
  const directions = [new THREE.Vector3(-1,0,0), new THREE.Vector3(1,0,0),
    new THREE.Vector3(0,0,-1), new THREE.Vector3(0,0,1)];
  return [.965, 1.025, 1.085].map(height => {
    const origin = new THREE.Vector3(-.165, height, -.075);
    const probes = directions.map(dir => {
      const [hit] = new THREE.Raycaster(origin, dir, 0, .1).intersectObject(rest, false);
      if (!hit?.face || !hit.barycoord) throw new Error("Missing right elbow surface");
      const {a,b,c} = hit.face, w = hit.barycoord;
      return (mesh: THREE.Mesh) => mesh.getVertexPosition(a, new THREE.Vector3()).multiplyScalar(w.x)
        .addScaledVector(mesh.getVertexPosition(b, new THREE.Vector3()), w.y)
        .addScaledVector(mesh.getVertexPosition(c, new THREE.Vector3()), w.z);
    });
    const dimensions = (mesh: THREE.Mesh) => {
      const width = probes[1]!(mesh).sub(probes[0]!(mesh));
      const depth = probes[3]!(mesh).sub(probes[2]!(mesh));
      return [width.length(), depth.length(), width.cross(depth).length()];
    };
    const neutral = dimensions(rest);
    return () => dimensions(body).map((value, i) => value / neutral[i]!);
  });
}

it.each(["bench","washing"] as const)("keeps the %s elbow solid and the cloth in the hand through a whole stroke", id => {
  const pair = actors.filter(actor => actor.id === id);
  expect(pair).toHaveLength(2);
  for (const {mesh} of pair) {
    const sections = elbowSections(mesh);
    const hand = handVertices(mesh, id);
    const cloth = mesh.getObjectByName("hand_cloth")!;
    const toCloth = cottonGrip(cloth);
    const stroke = new THREE.Box3();
    let smallest = 1, largest = 1, gripGap = 0;
    const frames = Math.ceil(ACTIVITIES[id].cycle * 60);
    for (let frame = 0; frame <= frames; frame++) {
      draw(frame / frames * ACTIVITIES[id].cycle);
      for (const sample of sections) {
        const ratios = sample();
        smallest = Math.min(smallest, ...ratios);
        largest = Math.max(largest, ...ratios);
      }
      const cotton = cottonVertices(cloth);
      const contact = Math.min(...hand.map(i =>
        toCloth(mesh.localToWorld(mesh.getVertexPosition(i, new THREE.Vector3())), cotton)));
      gripGap = Math.max(gripGap, contact);
      stroke.expandByPoint(cloth.position);
    }
    expect(largest, mesh.name + " elbow expansion").toBeLessThan(1.35);
    expect(smallest, mesh.name + " elbow thickness").toBeGreaterThan(.75);
    expect(gripGap, mesh.name + " hand to cotton surface").toBeLessThan(.005);
    expect(stroke.max.y - stroke.min.y, "working hand stroke").toBeGreaterThan(.12);
  }
});

it("protects the seated guests' real knees and toes wherever they extend in front of a bench", () => {
  const walls = wallsFor(LEVEL, {kidsGate:"open", frontExit:"closed"});
  for (const time of [0, 2.5, 5, 7]) {
    draw(time);
    for (const {id,mesh} of actors.filter(a => a.id.startsWith("seat"))) {
      const slot = Number(id.slice(4));
      const bench = LEVEL.npcs[slot]!;
      const floorY = SAUNA_NPC_ANCHORS[slot]!.floorY;
      const count = mesh.geometry.getAttribute("position").count;
      let beyond = 0;
      for (let i = 0; i < count; i++) {
        const p = mesh.localToWorld(mesh.getVertexPosition(i,new THREE.Vector3()));
        if (p.y - floorY >= .55 || p.x <= bench.maxX) continue;
        expect(walls.some(w => containsPoint(w,p)), `${id} foot/knee ${p.toArray().join(",")}`).toBe(true);
        beyond++;
      }
      expect(beyond,id).toBeGreaterThan(0);
    }
  }
});

it("alternates the guardian's planted soles while walking and eases back into the waiting pose",()=>{
  const mesh=actors.find(a=>a.id==="guardian")!.mesh;
  const pos=mesh.geometry.getAttribute("position");
  const feet=[-1,1].map(side=>Array.from({length:pos.count},(_,i)=>i).filter(i=>pos.getY(i)<.05 && side*pos.getX(i)>0));
  const initial=state.guardian.pos.x;
  const leads=new Set<number>();
  let planted=-1, position=0, checked=0;
  for(let n=1;n<=120;n++) {
    state.guardian.pos.x=initial+n*2.5/60; draw(11+n/60);
    const height=feet.map(ids=>Math.min(...ids.map(i=>mesh.getVertexPosition(i,new THREE.Vector3()).y)));
    expect(Math.min(...height)).toBeLessThan(.006);
    const difference=height[0]!-height[1]!;
    if(Math.abs(difference)>.018) leads.add(Math.sign(difference));
    const side=Math.abs(difference)>.018 ? (difference<0 ? 0 : 1) : -1;
    if(side>=0 && n>35) {
      const contact=mesh.localToWorld(mesh.getVertexPosition(feet[side]![0]!,new THREE.Vector3())).x;
      if (planted===side) {
        expect(Math.abs(contact-position),"planted guardian foot motion per frame").toBeLessThan(.007);
        checked++;
      }
      position=contact;
    }
    planted=n>35 ? side : -1;
  }
  expect(leads.size).toBe(2);
  expect(checked).toBeGreaterThan(30);
  for(let i=1;i<90;i++)draw(13+i/60);
  expect(mesh.morphTargetInfluences!.slice(2).every(v=>v<.001)).toBe(true);
  state.guardian.pos.x=initial;
});

it.each([60,120])("plants the real guardian's feet while turning back from the latch and escorting the child at %i Hz", hz => {
  const sim = new Sim(), w = LEVEL.waypoints;
  Object.assign(sim.state.player,{stage:"child",wet:"wet",towel:"head",pos:{...w.gateIn},zone:"kids_room"});
  sim.state.milk.milk1=sim.state.milk.milk2="collected";
  const mesh = actors.find(a=>a.id === "guardian")!.mesh;
  const body = (game as unknown as {guardian:THREE.Group}).guardian;
  const headingX = () => new THREE.Vector3(0,0,1).applyQuaternion(body.quaternion).x;
  const pos = mesh.geometry.attributes.position!;
  const soles = [-1,1].map(sign=>Array.from({length:pos.count},(_,i)=>i)
    .filter(i=>pos.getY(i)<.05 && sign*pos.getX(i)>0));
  const travel = new SoleTravel(), step = sim.step.bind(sim);
  game.resetPresentation();
  let frame=0;
  sim.step = input => {
    const events = step(input);
    const view = deriveView(sim.state,LEVEL);
    for (let sub=0;sub<hz/60;sub++) {
      game.positionCharacters(view,frame++/hz,facing);
      const feet = soles.map(ids=>ids.map(i=>mesh.localToWorld(mesh.getVertexPosition(i,new THREE.Vector3()))));
      const heights = feet.map(points=>Math.min(...points.map(p=>p.y)));
      expect(Math.abs(Math.min(...heights))).toBeLessThan(.006);
      const diff = heights[0]!-heights[1]!;
      const side = diff < -.018 ? 0 : diff > .018 ? 1 : -1;
      travel.record(side,side < 0 ? [] : feet[side]!);
    }
    return events;
  };
  sim.idle(265);
  expect(sim.state.guardian.pos).toEqual(LEVEL.guardianPath[3]);
  expect(headingX()).toBeLessThan(-.999);
  const stopped = travel.frames;
  expect(sim.press("interact")).toContainEqual({kind:"guardianJoined"});
  sim.idle(28);
  expect(sim.state.guardian.pos.x).toBeGreaterThan(2);
  expect(headingX()).toBeGreaterThan(.999);
  expect(travel.frames-stopped).toBeGreaterThan(8);
  sim.idle(270);
  expect(sim.state.guardian.pos).toEqual(LEVEL.guardianPath[6]);
  const door = travel.frames;
  sim.walk([w.gateOut,{x:3.1,z:2.3},w.bathMid,w.saunaDoorDry]);
  sim.press("interact"); sim.idle(120); sim.walk([w.saunaIn]);
  expect(isSauna(sim.state.player.zone)).toBe(true);
  expect(isSauna(zoneAt(LEVEL,sim.state.guardian.pos)!)).toBe(true);
  expect(travel.frames-door).toBeGreaterThan(12);
  expect(travel.frameMax).toBeLessThan(.007);
  expect(travel.stanceMax).toBeLessThan(.015);
});
