// Actual exported skinning and GameScene attachments, without a GPU. The
// optional source directory lets the asset pipeline test candidates before
// promotion; ordinary CI always checks the models shipped in public/models.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { bindHumanMotion, HUMAN_WALK_BONES } from "../src/view/humanMotion";
import { tick } from "../src/core/tick";
import { EMPTY_INPUT } from "../src/core/types";
import { CHILD_RUN_SPEED, WALK_SPEED, WIPE_TICKS } from "../src/core/tuning";
import { BODY_HEIGHT, deriveView } from "../src/view/deriveView";
import { createInitialState } from "../src/core/initialState";
import { LEVEL } from "../src/level/layout";
import { GameScene } from "../src/view/scene";
import { expandWorld } from "../src/view/expandedWorld";
import { bathFooting, plungeAccess } from "../src/sim/bathing";
import { FacingTracker } from "../src/view/shoulder";
import { SoleTravel } from "./helpers/soleTravel";
import { attachCotton, chestContact, cottonGrip, cottonVertices, headVertices, loadRigAsset as load } from "./helpers/rigAssets";
import { separatingGap } from "./helpers/separatingPlane";
import { Sim } from "./helpers/sim";
import { duckFindsFirstMilk } from "./helpers/route";
import { OVERVIEW } from "../src/view/camera";
import { TOWEL_DEPTH, TOWEL_THICKNESS } from "../src/view/humanModel";
import type { CharacterId, HighDoorId, HumanId, MilkId } from "../src/core/types";

vi.mock("three", async () => {
  const actual = await vi.importActual<typeof import("three")>("three");
  return { ...actual, WebGLRenderer: class { domElement = {}; setPixelRatio() {} render() {} } };
});
afterEach(() => vi.unstubAllGlobals());

const world = (node: THREE.Object3D) => node.getWorldPosition(new THREE.Vector3());
const point = (mesh: THREE.SkinnedMesh, index: number) => mesh.getVertexPosition(index, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
const meshes = (root: THREE.Object3D) => ["outfit_clothed", "outfit_bath"].map(name => root.getObjectByName(name) as THREE.SkinnedMesh);

/** Timeout for the per-vertex stride check only; see the note at that case. */
const RIG_STRIDE_TIMEOUT_MS = 20_000;

function rigScene() {
  vi.stubGlobal("window",{devicePixelRatio:1});
  vi.stubGlobal("document",{createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})});
  return new GameScene({appendChild(){}} as unknown as HTMLElement,LEVEL);
}

describe("shipped human rigs", () => {
  it.each(["child", "adult"] as const)("%s has two bounded skins on the same named skeleton and a bone-parented hand", async id => {
    const root = await load(id);
    const outfits = meshes(root);
    for (const mesh of outfits) {
      expect(mesh).toBeInstanceOf(THREE.SkinnedMesh);
      expect(mesh.skeleton.bones.length).toBeLessThanOrEqual(40);
      for (const name of HUMAN_WALK_BONES) expect(mesh.skeleton.bones.map(b => b.name)).toContain(name);
      const weights = mesh.geometry.getAttribute("skinWeight");
      expect(weights.itemSize).toBe(4);
      for (let i = 0; i < weights.count; i++) {
        expect(weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i)).toBeCloseTo(1, 5);
      }
    }
    expect(outfits[0]!.skeleton.bones).toEqual(outfits[1]!.skeleton.bones);
    let parent = root.getObjectByName("socket_hand_r")!.parent;
    while (parent && parent.name !== "forearm_r") parent = parent.parent;
    expect(parent?.name).toBe("forearm_r");
    expect(bindHumanMotion(root, BODY_HEIGHT[id])).toBeTruthy();
  });

  it.each([
    ["child", 2.5], ["child", 4.5], ["adult", 2.5], ["adult", 4.5],
  ] as const)("%s at %s m/s deforms both outfits through grounded strides without warping its face", async (id, speed) => {
    const root = await load(id);
    const height = BODY_HEIGHT[id];
    const motion = bindHumanMotion(root, height)!;
    root.updateMatrixWorld(true);
    const head = root.getObjectByName("head")!;
    const samples = meshes(root).map(mesh => {
      const rest = Array.from({ length: mesh.geometry.getAttribute("position").count }, (_, i) => point(mesh, i));
      return { mesh, rest, soles: rest.flatMap((p, i) => p.y < .12 * height ? [i] : []),
        face: rest.flatMap((p, i) => p.y > .8 * height
          ? [{i, local:head.worldToLocal(p.clone())}] : []) };
    });
    const hand = root.getObjectByName("socket_hand_r")!;
    const handRest = root.worldToLocal(world(hand));
    motion.update({ position: { x: 0, z: 0 }, time: 0 });
    let maxFootMotion = 0;
    let maxHandMotion = 0;
    // Actual walk/run speeds over several cycles, including full knee lift.
    for (let frame = 1; frame <= 180; frame++) {
      motion.update({ position: { x: 0, z: speed * frame / 60 }, time: frame / 60 });
      root.updateMatrixWorld(true);
      maxHandMotion = Math.max(maxHandMotion, root.worldToLocal(world(hand)).distanceTo(handRest));
      for (const { mesh, rest, soles, face } of samples) {
        const solePoints = soles.map(i => point(mesh, i));
        const bottom = Math.min(...solePoints.map(p => p.y));
        expect(bottom, `${id} ${mesh.name} floor at frame ${frame}`).toBeGreaterThan(-.004);
        expect(bottom, `${id} ${mesh.name} stance at frame ${frame}`).toBeLessThan(.006);
        for (const i of soles) maxFootMotion = Math.max(maxFootMotion, root.worldToLocal(point(mesh, i)).distanceTo(rest[i]!));
        for (const {i,local} of face) expect(head.worldToLocal(point(mesh,i)).distanceTo(local)).toBeLessThan(1e-5);
      }
    }
    expect(maxFootMotion).toBeGreaterThan(.08);
    expect(maxHandMotion).toBeGreaterThan(.035);
    motion.update({ position: { x: 0, z: speed * 181 / 60 }, time: 181 / 60, holdRight: true, holdLeft: id === "adult" });
    root.updateMatrixWorld(true);
    expect(root.worldToLocal(world(hand)).distanceTo(handRest)).toBeLessThan(1e-6);
    // Every vertex of both skins is checked on 180 frames. The child cases took
    // about 4.6–5.7 s on a shared CI runner (the 5 s default failed once at 5663 ms
    // with no assertion failure), so this case alone gets a finite, wider limit.
  }, RIG_STRIDE_TIMEOUT_MS);

  it.each(["child", "adult"] as const)("%s walks as the sole growth body with attached towels, no floating label and unchanged milk/doors", async id => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }) }) });
    const scene = new GameScene({ appendChild() {} } as unknown as HTMLElement, LEVEL);
    const internals = scene as unknown as {
      chars: Record<CharacterId, THREE.Group>; towels: Record<HumanId, THREE.Object3D>; items: Record<MilkId, THREE.Object3D>;
      highDoors: Record<HighDoorId, THREE.Object3D>; guardian: THREE.Object3D;
    };
    const root = await load(id); scene.setCharacterModel(id, root);
    const state = createInitialState(LEVEL);
    state.player.stage = id; state.player.towel = "head";
    state.milk.milk1 = "collected"; state.doors.kidsGate = "open";
    let view = deriveView(state, LEVEL);
    const facing = new FacingTracker();
    const start = state.player.pos.x;
    for (let i = 0; i <= 90; i++) {
      state.player.pos.x = start + i * .02;
      view = deriveView(state, LEVEL); facing.update(view);
      scene.positionCharacters(view, i / 60, facing);
    }
    expect(Object.entries(internals.chars).filter(([, node]) => node.visible).map(([key]) => key)).toEqual([id]);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(internals.chars[id].quaternion);
    expect(forward.distanceTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(1e-6);
    const towel = internals.towels[id];
    expect(world(towel).y).toBeCloseTo(world(root).y + BODY_HEIGHT[id] + TOWEL_THICKNESS / 2, 3);
    // The authored socket remains in the rig contract, but the view no longer
    // attaches a floating name tag to it.
    const labelSocket = root.getObjectByName("socket_label");
    expect(labelSocket).toBeDefined();
    expect(world(labelSocket!).toArray().every(Number.isFinite)).toBe(true);
    const labels: THREE.Sprite[] = [];
    internals.chars[id].traverse(o => { if (o instanceof THREE.Sprite) labels.push(o); });
    expect(labels).toEqual([]);
    state.player.towel = "held";
    state.player.pos.x += .02;
    view = deriveView(state, LEVEL); facing.update(view);
    const fromHead = world(towel);
    scene.positionCharacters(view, 91 / 60, facing);
    expect(world(towel).distanceTo(fromHead)).toBeLessThan(.12);
    for (let frame = 92; frame <= 134; frame++) scene.positionCharacters(view,frame/60,facing);
    scene.render(view, OVERVIEW, true);
    const hand = world(root.getObjectByName("socket_hand_r")!);
    const towelTop = world(towel); towelTop.y += TOWEL_DEPTH / 2;
    expect(towelTop.distanceTo(hand)).toBeLessThan(1e-6);
    expect(internals.items.milk1.visible).toBe(false);
    expect(internals.items.milk2.visible).toBe(true);
    expect(world(internals.items.milk2).distanceTo(new THREE.Vector3(view.milk.milk2.pos.x, 0, view.milk.milk2.pos.z))).toBeLessThan(1e-6);
    expect(internals.highDoors.kidsGate.visible).toBe(false);
    expect(internals.highDoors.frontExit.visible).toBe(true);
    expect(world(internals.guardian).distanceTo(new THREE.Vector3(view.guardian.x, view.guardian.y, view.guardian.z))).toBeLessThan(1e-6);
  });

  it.each([WALK_SPEED.child, CHILD_RUN_SPEED])("plants the Child soles and alternates feet at %s m/s on both skins", async speed => {
    const root = await load("child"), motion = bindHumanMotion(root,BODY_HEIGHT.child)!;
    root.updateMatrixWorld(true);
    const soles = meshes(root).flatMap(mesh => ([-1,1] as const).map(side => {
      const atRest = Array.from({length:mesh.geometry.getAttribute("position").count},(_,i)=>point(mesh,i));
      const ids = atRest.flatMap((p,i)=>side*p.x>.03 && p.y<.013 ? [i] : []);
      expect(ids.length).toBeGreaterThan(4);
      return {mesh,ids,side,prev:new THREE.Vector3(),supported:false,samples:0,slip:0};
    }));
    const legs: number[] = [];
    let last = 0;
    for (let frame=0;frame<240;frame++) {
      const s=frame*speed/60;
      root.position.z=s;
      motion.update({position:{x:0,z:s},time:frame/60});
      root.updateMatrixWorld(true);
      const ankles = ["foot_r","foot_l"].map(name=>world(root.getObjectByName(name)!));
      const diff=ankles[0]!.y-ankles[1]!.y;
      const support = diff<-.012 ? -1 : diff>.012 ? 1 : 0;
      if (frame>60 && support && support!==last) { legs.push(support); last=support; }
      for (const sole of soles) {
        const p=new THREE.Vector3();
        for (const i of sole.ids) p.add(point(sole.mesh,i));
        p.multiplyScalar(1/sole.ids.length);
        const grounded = frame>60 && support === sole.side;
        if (sole.supported && grounded) {
          sole.slip=Math.max(sole.slip,Math.abs(p.z-sole.prev.z));
          sole.samples++;
        }
        sole.prev.copy(p); sole.supported=grounded;
      }
    }
    const stepRate=legs.length/3;
    expect(stepRate).toBeGreaterThan(speed === WALK_SPEED.child ? 2 : 3);
    expect(stepRate).toBeLessThan(speed === WALK_SPEED.child ? 3.2 : 4.1);
    soles.forEach(sole => {
      expect(sole.samples).toBeGreaterThan(24);
      expect(sole.slip,`${sole.mesh.name} supported-foot displacement per frame`).toBeLessThan(.006);
    });
  });

  it.each(["clothed","unclothed"] as const)("plants the %s child's actual sole through turns, stops and restarts", async clothing => {
    const scene = rigScene(), root = await load("child");
    scene.setCharacterModel("child",root);
    const mesh = root.getObjectByName(clothing === "clothed" ? "outfit_clothed" : "outfit_bath") as THREE.SkinnedMesh;
    const rest = Array.from({length:mesh.geometry.attributes.position!.count},(_,i)=>root.worldToLocal(point(mesh,i)));
    const soles = [-1,1].map(sign=>rest.flatMap((p,i)=>p.x*sign>.03 && p.y<.013 ? [i] : []));
    expect(soles.every(sole=>sole.length>4)).toBe(true);
    let low = Infinity, high = -Infinity;
    for (const water of [false,true]) for (const run of [false,true]) for (const turn of [90,180]) {
      let state = createInitialState(LEVEL);
      const facing = new FacingTracker();
      facing.lookAlong(Math.PI);
      Object.assign(state.player,{stage:"child",clothing,towel:"head",pos:{x:7.35,z:water ? 6.4 : 1.4},zone:water ? "bathwater" : "bath"});
      scene.resetPresentation();
      let frame = 0;
      const travel = new SoleTravel();
      const step = (x: number,z: number) => {
        state = tick(state,{...EMPTY_INPUT,move:{x,z},run},LEVEL).state;
        const view = deriveView(state,LEVEL);
        facing.update(view); scene.positionCharacters(view,frame++/60,facing);
        root.updateWorldMatrix(true,false); root.updateMatrixWorld(true);
        const feet = soles.map(ids=>ids.map(i=>point(mesh,i)));
        // A shoe rolling off its toe raises its ankle while it still bears
        // weight. Identify support on the actual tile under the sole.
        const gaps = feet.map(foot=>Math.min(...foot.map(p=>p.y-bathFooting(LEVEL,p).ground)));
        const side = gaps[0]! < .004 && gaps[1]! > .012 ? 0
          : gaps[1]! < .004 && gaps[0]! > .012 ? 1 : -1;
        travel.record(side,side < 0 ? [] : feet[side]!);
        const clearance = Math.min(...feet.flat().map(p=>p.y-bathFooting(LEVEL,p).ground));
        low = Math.min(low,clearance); high = Math.max(high,clearance);
        return view;
      };
      step(0,0);
      expect(mesh.visible).toBe(true);
      for (let i=0;i<89;i++) step(0,1);
      const before = {...state.player.pos}, straight = travel.frames;
      const x = turn === 90 ? 1 : 0, z = turn === 90 ? 0 : -1;
      for (let i=0;i<32;i++) step(x,z);
      expect(travel.frames-straight).toBeGreaterThan(8);
      expect((state.player.pos.x-before.x)*x+(state.player.pos.z-before.z)*z).toBeGreaterThan(.25);
      const forward = () => new THREE.Vector3(0,0,1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
      const direction = new THREE.Vector3(x,0,z);
      expect(forward().dot(direction)).toBeGreaterThan(.82);
      if (water) expect(deriveView(state,LEVEL).waterDepth).toBeCloseTo(.262,3);
      for (let i=0;i<55;i++) step(0,0);
      expect(forward().dot(direction)).toBeGreaterThan(.999);
      const stopped = travel.frames;
      for (let i=0;i<27;i++) step(x,z);
      expect(travel.frames-stopped).toBeGreaterThan(6);
      const scenario = `${clothing}, water=${water}, running=${run}, turn=${turn}`;
      expect(travel.frameMax, scenario+" single frame").toBeLessThan(.006);
      expect(travel.stanceMax, scenario+" whole contact").toBeLessThan(.015);
    }
    expect(low).toBeGreaterThan(-.012); expect(high).toBeLessThan(.015);
  });

  for (const bath of ["main","plunge"] as const) for (const clothing of ["clothed","unclothed"] as const) {
    it.each([90,180])(`plants the adult's ${clothing} soles through a %i-degree turn in the ${bath} bath`, async turn => {
      const scene = rigScene(), root = await load("adult");
      scene.setCharacterModel("adult",root);
      const towel = await attachCotton(scene,"adult");
      const cotton: THREE.Mesh[] = [];
      towel.traverse(o => { if (o instanceof THREE.Mesh) cotton.push(o); });
      expect(cotton.length).toBeGreaterThan(0);
      const mesh = meshes(root)[clothing === "clothed" ? 0 : 1]!;
      const rest = Array.from({length:mesh.geometry.attributes.position!.count},(_,i)=>root.worldToLocal(point(mesh,i)));
      const soles = [-1,1].map(sign=>rest.flatMap((p,i)=>p.x*sign>.03 && p.y<.013 ? [i] : []));
      expect(soles.every(s=>s.length>4)).toBe(true);
      const ramp = plungeAccess(LEVEL), forward = bath === "main" ? 1 : -1;
      const start = bath === "main" ? {x:7.35,z:5.15} : {x:(ramp.left+ramp.right)/2,z:ramp.outside+.18};
      const turnZ = bath === "main" ? 7.5 : ramp.inside-.20;
      const facing = new FacingTracker();
      facing.lookAlong(forward === 1 ? Math.PI : 0);
      let state = createInitialState(LEVEL), frame = 0;
      Object.assign(state.player,{stage:"adult",clothing,towel:"held",wet:"dry",zone:"bath",pos:start});
      state.milk = { milk1:"collected", milk2:"collected", milk3:"collected", milk4:"collected" };
      expect(bathFooting(LEVEL,start).depth).toBe(0);
      const travel = new SoleTravel(), center = new SoleTravel();
      let minClearance=Infinity, maxSupportGap=-Infinity, minHemClearance=Infinity;
      const step = (x:number,z:number) => {
        state=tick(state,{...EMPTY_INPUT,move:{x,z}},LEVEL).state;
        const view=deriveView(state,LEVEL);
        facing.update(view); scene.positionCharacters(view,frame++/60,facing);
        root.updateWorldMatrix(true,false); root.updateMatrixWorld(true);
        const feet=soles.map(indices=>indices.map(i=>point(mesh,i)));
        const gaps=feet.map(foot=>Math.min(...foot.map(p=>p.y-bathFooting(LEVEL,p).ground)));
        minClearance=Math.min(minClearance,...gaps);
        maxSupportGap=Math.max(maxSupportGap,Math.min(...gaps));
        const diff=world(root.getObjectByName("foot_r")!).y-world(root.getObjectByName("foot_l")!).y;
        let side = diff < -.012 ? 0 : diff > .012 ? 1 : -1;
        // A foot lower than its neighbour on a ramp can still be in the air.
        if (side >= 0 && (view.waterDepth <= 0 || Math.abs(gaps[side]!) > .004)) side=-1;
        const planted = side < 0 ? [] : feet[side]!;
        travel.record(side,planted);
        center.record(side,side < 0 ? [] : [planted.reduce((sum,p)=>sum.add(p),new THREE.Vector3()).divideScalar(planted.length)]);
        if (view.waterDepth > .22) {
          towel.updateWorldMatrix(true,true);
          const surface = view.focus.y-BODY_HEIGHT.adult/2+view.waterDepth;
          for (const part of cotton) for (let i=0;i<part.geometry.attributes.position!.count;i++)
            minHemClearance=Math.min(minHemClearance,part.localToWorld(part.getVertexPosition(i,new THREE.Vector3())).y-surface);
        }
        return feet.flat();
      };
      step(0,0);
      while (frame<240 && forward*(turnZ-state.player.pos.z)>0) step(0,forward);
      expect(Math.abs(state.player.pos.z-turnZ)).toBeLessThan(.035);
      expect(bathFooting(LEVEL,state.player.pos).depth).toBeCloseTo(bath === "main" ? .262 : .480,3);
      expect(mesh.visible).toBe(true);
      const x=turn===90 ? 1 : 0, z=turn===180 ? -forward : 0;
      const before={...state.player.pos}, straight=travel.frames;
      const count=bath==="main" ? 32 : 9;
      for(let i=0;i<count;i++) step(x,z);
      expect(travel.frames).toBeGreaterThan(straight);
      expect((state.player.pos.x-before.x)*x+(state.player.pos.z-before.z)*z).toBeGreaterThan(.10);
      for(let i=0;i<64;i++) step(0,0);
      expect(travel.frames-straight).toBeGreaterThan(3);
      const facingAfter = new THREE.Vector3(0,0,1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
      expect(facingAfter.dot(new THREE.Vector3(x,0,z))).toBeGreaterThan(.999);
      const stopped=step(0,0), still=step(0,0);
      expect(Math.max(...still.map((p,i)=>p.distanceTo(stopped[i]!)))).toBeLessThan(.0001);
      const resumed=travel.frames;
      for(let i=0;i<20;i++) step(-x,-z);
      expect(travel.frames-resumed).toBeGreaterThan(2);
      expect(state.outcome.kind).toBe("playing");
      expect(minClearance).toBeGreaterThan(-.012);
      expect(maxSupportGap).toBeLessThan(.015);
      expect(Number.isFinite(minHemClearance)).toBe(true);
      expect(minHemClearance).toBeGreaterThan(0);
      for (const track of [center,travel]) {
        expect(track.frameMax,"one grounded frame").toBeLessThan(.006);
        expect(track.stanceMax,"whole contact").toBeLessThan(.015);
      }
    });
  }

  it("removes the second bottle's support before growth, restore and the next steps on the actual lining",async () => {
    const scene = rigScene(), root = await load("child");
    scene.setCharacterModel("child",root);
    const mesh = root.getObjectByName("outfit_bath") as THREE.SkinnedMesh;
    const sole = Array.from({length:mesh.geometry.attributes.position!.count},(_,i)=>i)
      .filter(i=>root.worldToLocal(point(mesh,i)).y<.09);
    const lining = (scene as unknown as {scene:THREE.Scene}).scene.getObjectByName("bath_entries")!;
    const stand = lining.getObjectByName("milk2_stand")!;
    const building = await load("sento_environment");
    expandWorld(building); building.updateMatrixWorld(true);
    // Cache the authored triangles near the bottle. On leaving the basin a
    // toe can already touch the building. Keep every face in the tested area.
    const center = LEVEL.nodes.milk2;
    const near = new THREE.Box3(new THREE.Vector3(center.x-1,-1,center.z-1),new THREE.Vector3(center.x+1,.5,center.z+1));
    const floors: THREE.Triangle[] = [];
    building.getObjectByName("environment_static")!.traverseVisible(node=>{
      if (!(node instanceof THREE.Mesh)) return;
      const g = node.geometry, count = g.index?.count ?? g.attributes.position!.count;
      for (let i=0;i<count;i+=3) {
        const vertex = (j:number) => node.localToWorld(node.getVertexPosition(g.index?.getX(j) ?? j,new THREE.Vector3()));
        const triangle = new THREE.Triangle(vertex(i),vertex(i+1),vertex(i+2));
        if (near.intersectsTriangle(triangle)) floors.push(triangle);
      }
    });
    const cast = new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0));
    const hit = new THREE.Vector3();
    const tile = (x:number,z:number) => {
      cast.ray.origin.set(x,.5,z);
      if (!near.containsPoint(cast.ray.origin)) throw Error(`Sole outside tested area at (${x}, ${z})`);
      let y = cast.intersectObjects(lining.children.filter(m=>m.visible),false)[0]?.point.y ?? -Infinity;
      for (const t of floors) {
        if (cast.ray.intersectTriangle(t.a,t.b,t.c,false,hit)) y = Math.max(y,hit.y);
      }
      if (!Number.isFinite(y)) throw Error(`No floor below (${x}, ${z})`);
      return y;
    };
    for (const [x,z] of [[1.87,7.50],[1.77,7.50],[1.84,7.60]] as const) {
      const sim = new Sim(), facing = new FacingTracker();
      duckFindsFirstMilk(sim);
      sim.walk([LEVEL.waypoints.poolIn,{x,z}]);
      // Hold the stick with the exact remaining length to reach the repro coordinates.
      for (let i=0;i<4;i++) sim.step({move:{x:(x-sim.pos().x)*60/WALK_SPEED.duck,z:(z-sim.pos().z)*60/WALK_SPEED.duck}});
      expect(sim.pos().x).toBeCloseTo(x,5); expect(sim.pos().z).toBeCloseTo(z,5);
      scene.resetPresentation();
      let frame=0;
      const draw = () => {
        const view = deriveView(sim.state,LEVEL); facing.update(view);
        scene.positionCharacters(view,frame++/60,facing); scene.render(view,OVERVIEW,false);
        lining.updateWorldMatrix(true,true);
        root.updateWorldMatrix(true,false); root.updateMatrixWorld(true);
      };
      draw(); expect(stand.visible).toBe(true); expect(tile(1.87,7.50)).toBeCloseTo(0,5);
      sim.press("interact"); expect(sim.stage).toBe("child");
      expect(sim.pos().x).toBeCloseTo(x,5); expect(sim.pos().z).toBeCloseTo(z,5);
      const support = () => {
        draw(); expect(stand.visible).toBe(false);
        const bottom = Math.min(...sole.map(i=>{const p=point(mesh,i);return p.y-tile(p.x,p.z);}));
        expect(bottom,`sole at (${x}, ${z})`).toBeGreaterThan(-.012);
        expect(bottom,`support at (${x}, ${z})`).toBeLessThan(.015);
      };
      support();
      expect(sim.state.lastCheckpoint).toBe("childGrown");
      for(let n=0;n<12;n++){sim.step({move:{x:-1,z:0}});support();}
      sim.press("restart");scene.resetPresentation();support();
      expect(sim.state.player.pos).toEqual(LEVEL.growthSpots.milk2);
      for(let n=0;n<12;n++){sim.step({move:{x:0,z:1}});support();}
    }
  });

  it.each(["child","adult"] as const)("%s keeps the real cotton in the hand and wipes the actual front of each outfit", async id => {
    vi.stubGlobal("window",{devicePixelRatio:1});
    vi.stubGlobal("document",{createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})});
    const scene=new GameScene({appendChild(){}} as unknown as HTMLElement,LEVEL);
    const root=await load(id); scene.setCharacterModel(id,root);
    const towel=await attachCotton(scene,id);
    const clock={frame:0};
    for (const clothing of ["unclothed","clothed"] as const) for (const start of ["held","head"] as const) {
      let s=createInitialState(LEVEL);
      Object.assign(s.player,{stage:id,towel:start,wet:"wet",clothing,zone:"bath",pos:{...LEVEL.waypoints.bathDoorDry}});
      scene.resetPresentation();
      const facing=new FacingTracker();
      const draw=()=>{scene.positionCharacters(deriveView(s,LEVEL),clock.frame++/60,facing);root.updateWorldMatrix(true,false);root.updateMatrixWorld(true);towel.updateWorldMatrix(true,true);};
      draw();draw();
      const heldTop=()=>towel.localToWorld(new THREE.Vector3(0,0,-TOWEL_DEPTH/2));
      const palm=()=>world(root.getObjectByName("socket_hand_r")!);
      if (start === "held") expect(heldTop().distanceTo(palm())).toBeLessThan(.002);
      s=tick(s,{...EMPTY_INPUT,interact:true},LEVEL).state;
      expect(s.wipeTicks).toBe(WIPE_TICKS);
      const skin=root.getObjectByName(clothing==="clothed" ? "outfit_clothed" : "outfit_bath") as THREE.SkinnedMesh;
      const measureChest=chestContact(root,skin);
      const chestSamples: THREE.Vector3[]=[];
      const gaps: number[]=[];
      for (let i=0;i<WIPE_TICKS+25;i++) {
        draw();
        if (i>=WIPE_TICKS*.25 && i<=WIPE_TICKS*.73 && i%5===0) {
          expect(heldTop().distanceTo(palm())).toBeLessThan(.002);
          const p=root.worldToLocal(palm()); chestSamples.push(p);
          const signed=measureChest(cottonVertices(towel,3));
          expect(signed.length, `${id}/${clothing}: cotton overlaps the torso at frame ${i}`).toBeGreaterThan(3);
          gaps.push(Math.min(...signed));
        }
        s=tick(s,EMPTY_INPUT,LEVEL).state;
      }
      expect(s.player).toMatchObject({towel:"head",wet:"dry"});
      const travel=new THREE.Box3().setFromPoints(chestSamples).getSize(new THREE.Vector3());
      expect(travel.length()).toBeGreaterThan(.075);
      expect(Math.max(...gaps),`${id}/${clothing} cloth-to-torso gap`).toBeLessThan(.018);
      expect(Math.min(...gaps),`${id}/${clothing} torso penetration`).toBeGreaterThan(-.018);
      expect(towel.rotation.x).toBeCloseTo(0);
    }
  },20000);

  it.each(["child","adult"] as const)("%s keeps every cotton face outside the moving head for the full E action",async id => {
    const scene=rigScene(), root=await load(id);
    scene.setCharacterModel(id,root);
    const towel=await attachCotton(scene,id);
    const gripDistance=cottonGrip(towel);
    const headNode=root.getObjectByName("head")!, hand=root.getObjectByName("socket_hand_r")!;
    for (const clothing of ["clothed","unclothed"] as const) {
      const skin = root.getObjectByName(clothing==="clothed" ? "outfit_clothed" : "outfit_bath") as THREE.SkinnedMesh;
      const posedHead=headVertices(skin);
      expect(posedHead().length).toBeGreaterThan(1200);
      let state=createInitialState(LEVEL);
      Object.assign(state.player,{stage:id,clothing,wet:"wet",towel:"head",zone:"bath",pos:{...LEVEL.waypoints.bathDoorDry}});
      scene.resetPresentation(); const facing=new FacingTracker();
      const pressTime = 1/60, taking = pressTime + .37, replacing = pressTime + 2.32;
      let transfer=NaN, returning=NaN, worst=Infinity, worstTime=0;
      let onCrown: THREE.Vector3 | undefined, maxGrip = 0, gripSamples = 0;
      // Use the real 60 Hz input clock. Draw at 120 Hz and additionally at the
      // two measured instants, including the part of a render frame between ticks.
      for(let frame=0;frame<=WIPE_TICKS+15;frame++) {
        state=tick(state,{...EMPTY_INPUT,interact:frame===1},LEVEL).state;
        if(frame===1) expect(state.wipeTicks).toBe(WIPE_TICKS);
        const view = deriveView(state,LEVEL);
        const times = [frame/60,(frame+.5)/60];
        for (const time of [taking,replacing])
          if (time >= frame/60 && time < (frame+1)/60) times.push(time);
        for (const time of times.sort((a,b)=>a-b)) {
          scene.positionCharacters(view,time,facing);
          root.updateWorldMatrix(true,false); root.updateMatrixWorld(true);
          towel.updateWorldMatrix(true,true);
          const head=posedHead(), cloth=cottonVertices(towel);
          const center=world(towel).sub(new THREE.Box3().setFromPoints(head).getCenter(new THREE.Vector3()));
          const normal=new THREE.Vector3(0,1,0).applyQuaternion(towel.getWorldQuaternion(new THREE.Quaternion()));
          const gap=separatingGap(head,cloth,[normal,new THREE.Vector3(0,1,0),new THREE.Vector3(0,-1,0),center]);
          if (gap < worst) { worst=gap; worstTime=time; }
          if (time===taking) transfer=gap;
          if (time===replacing) returning=gap;
          const place = headNode.worldToLocal(world(towel));
          onCrown ??= place.clone();
          if (place.distanceTo(onCrown) > .01) {
            const palm = world(hand);
            maxGrip = Math.max(maxGrip,gripDistance(palm,cloth));
            gripSamples++;
          }
        }
      }
      expect(transfer,"cotton clear of the head at 0.37 s").toBeGreaterThan(0);
      expect(returning,"cotton clear of the head at 2.32 s").toBeGreaterThan(0);
      expect(worst,`${id}/${clothing}, time ${worstTime}`).toBeGreaterThan(-.00002);
      expect(gripSamples).toBeGreaterThan(150);
      expect(maxGrip,`${id}/${clothing} palm to real cotton`).toBeLessThan(.013);
      expect(state.player).toMatchObject({towel:"head",wet:"dry"});
    }
  },20000);

  it.each(["child","adult"] as const)("%s takes a supported towel corner and returns it to the crown",async id => {
    vi.stubGlobal("window",{devicePixelRatio:1});
    vi.stubGlobal("document",{createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})});
    const scene=new GameScene({appendChild(){}} as unknown as HTMLElement,LEVEL);
    const root=await load(id); scene.setCharacterModel(id,root);
    const towel=await attachCotton(scene,id);
    const head=root.getObjectByName("head")!, hand=root.getObjectByName("socket_hand_r")!;
    const state=createInitialState(LEVEL), facing=new FacingTracker();
    Object.assign(state.player,{stage:id,towel:"head",pos:{...LEVEL.waypoints.bathDoorDry},zone:"bath"});
    let time=0;
    const draw=()=>{scene.positionCharacters(deriveView(state,LEVEL),time++/60,facing);};
    draw();draw();
    const crown=head.worldToLocal(world(towel)), standing=head.quaternion.clone();
    let previous=world(towel), samples=0;
    for (const place of ["held","head"] as const) {
      state.player.towel=place;
      for(let i=0;i<48;i++) {
        draw();
        const center=world(towel), onHead=head.localToWorld(crown.clone()).distanceTo(center)<.01;
        expect(center.distanceTo(previous),"cotton motion per 60 Hz frame").toBeLessThan(.068);
        previous=center;
        if(!onHead) {
          // Once the towel leaves the head its pinched top edge stays in the palm.
          const palm=towel.worldToLocal(world(hand));
          expect(Math.hypot(palm.y,palm.z+TOWEL_DEPTH/2)).toBeLessThan(.013);
          expect(Math.abs(palm.x)).toBeLessThan(.122);
          samples++;
        }
      }
    }
    expect(samples).toBeGreaterThan(35);
    expect(head.quaternion.angleTo(standing)).toBeLessThan(1e-5);
    expect(head.localToWorld(crown).distanceTo(world(towel))).toBeLessThan(.002);
  });

  it.each([
    ["child","tub"], ["adult","tub"], ["child","plunge"], ["adult","plunge"],
  ] as const)("%s grounds each sole on the %s and keeps the held hem above water",async (id,bath)=>{
    vi.stubGlobal("window",{devicePixelRatio:1});
    vi.stubGlobal("document",{createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})});
    const scene=new GameScene({appendChild(){}} as unknown as HTMLElement,LEVEL);
    const root=await load(id); scene.setCharacterModel(id,root);
    const palm=root.getObjectByName("socket_hand_r")!, spine=root.getObjectByName("spine")!;
    const towel=(scene as unknown as {towels:Record<HumanId,THREE.Group>}).towels[id];
    const s=createInitialState(LEVEL), facing=new FacingTracker();
    const ramp = plungeAccess(LEVEL);
    const pos = bath === "tub" ? {x:7.5,z:5} : {x:(ramp.left+ramp.right)/2,z:ramp.outside+.35};
    Object.assign(s.player,{stage:id,towel:"held",zone:"bath",pos});
    let frame=0, deep=0;
    const neutral=spine.quaternion.clone();
    const body = (scene as unknown as {chars: Record<HumanId,THREE.Group>}).chars[id];
    let lastYaw: number | undefined;
    const mesh=meshes(root)[1]!;
    const rest = Array.from({length:mesh.geometry.getAttribute("position").count},(_,i)=>root.worldToLocal(point(mesh,i)).y);
    const lowerLeg = rest.flatMap((y,i)=>y < BODY_HEIGHT[id]*.3 ? [i] : []);
    const route = bath === "tub" ? [[0,1,135],[0,0,45],[1,0,18],[0,-1,155],[0,0,75]] as const
      : [[0,-1,135],[0,0,45],[0,1,190],[0,0,75]] as const;
    let maxGap=-Infinity, lowest=Infinity, lowAt="", highAt="";
    for(const [dx,dz,frames] of route) {
      for(let i=0;i<frames;i++) {
        const next=tick(s,{...EMPTY_INPUT,move:{x:dx,z:dz}},LEVEL).state;
        Object.assign(s,next);
        const view=deriveView(s,LEVEL); facing.update(view);
        scene.positionCharacters(view,frame++/60,facing);
        root.updateWorldMatrix(true,false);root.updateMatrixWorld(true);
        if (lastYaw !== undefined) {
          const delta = body.rotation.y - lastYaw;
          expect(Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)))).toBeLessThan(8/60+.001);
        }
        lastYaw = body.rotation.y;
        const foot=view.focus.y-BODY_HEIGHT[id]/2;
        let sole = Infinity;
        for (const i of lowerLeg) {
          const p = point(mesh,i), gap = p.y - bathFooting(LEVEL,p).ground;
          if (gap < lowest) { lowest = gap; lowAt = `frame ${frame}, vertex ${i}`; }
          if (rest[i]! < .09) sole = Math.min(sole,gap);
        }
        if (sole > maxGap) { maxGap = sole; highAt = `frame ${frame}`; }
        const top=towel.localToWorld(new THREE.Vector3(0,0,-TOWEL_DEPTH/2));
        expect(top.distanceTo(world(palm))).toBeLessThan(.002);
        if(view.waterDepth>.22) {
          deep++;
          expect(top.y-TOWEL_DEPTH).toBeGreaterThan(foot+view.waterDepth);
        }
        if(dx===0 && dz===0 && i===40 && view.waterDepth>.22)
          expect(spine.quaternion.angleTo(neutral)).toBeGreaterThan(.006);
      }
    }
    expect(lowest,`sole intersects floor at ${lowAt}; max gap ${maxGap} at ${highAt}`).toBeGreaterThan(-.012);
    expect(maxGap,`no supporting foot at ${highAt}`).toBeLessThan(.015);
    expect(deep).toBeGreaterThan(40);
    expect(deriveView(s,LEVEL).waterDepth).toBe(0);
    expect(spine.quaternion.angleTo(neutral)).toBeLessThan(.001);
  });

  it("keeps hidden rigs at rest and starts each growth at rest without losing the player's facing", async () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }) }) });
    const scene = new GameScene({ appendChild() {} } as unknown as HTMLElement, LEVEL);
    const chars = (scene as unknown as { chars: Record<CharacterId, THREE.Group> }).chars;
    const roots = { child: await load("child"), adult: await load("adult") };
    for (const id of ["child", "adult"] as const) scene.setCharacterModel(id, roots[id]);
    const rest = Object.fromEntries(Object.entries(roots).map(([id, root]) => [id,
      HUMAN_WALK_BONES.map(name => root.getObjectByName(name)!.quaternion.clone())]));
    const isRest = (id: HumanId) => HUMAN_WALK_BONES.forEach((name, i) =>
      expect(roots[id].getObjectByName(name)!.quaternion.toArray()).toEqual(rest[id]![i]!.toArray()));
    const state = createInitialState(LEVEL), facing = new FacingTracker();
    let frame = 0;
    const draw = () => {
      const view = deriveView(state, LEVEL); facing.update(view);
      scene.positionCharacters(view, frame++ / 60, facing);
      expect(Object.entries(chars).filter(([, node]) => node.visible).map(([id]) => id)).toEqual([state.player.stage]);
    };
    draw();
    for (let i = 0; i < 60; i++) { state.player.pos.x += .02; draw(); }
    isRest("child"); isRest("adult");
    const yaw = facing.yaw();
    for (const stage of ["child", "adult"] as const) {
      state.player.stage = stage; state.player.towel = "head";
      state.player.pos.z += .3; // A growth safe-position change must not turn the player.
      draw(); isRest(stage); expect(facing.yaw()).toBe(yaw);
      for (let i = 0; i < 60; i++) { state.player.pos.x += .02; draw(); }
      expect(HUMAN_WALK_BONES.some((name, i) => roots[stage].getObjectByName(name)!.quaternion.angleTo(rest[stage]![i]!) > .01)).toBe(true);
      isRest(stage === "child" ? "adult" : "child");
    }
  });
});
