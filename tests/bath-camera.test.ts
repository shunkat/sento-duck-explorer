import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Box3, Group, Matrix4, Mesh, PerspectiveCamera, Raycaster, Scene, SkinnedMesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { HumanId, Vec2 } from "../src/core/types";
import { zoneOf } from "../src/core/initialState";
import { STICK_RADIUS, TOUCH_LOOK_RATE } from "../src/input/touch";
import { CHARACTER_RADIUS, LEVEL } from "../src/level/layout";
import { BATH_VISITORS } from "../src/level/visitors";
import { bathFooting, plungeAccess } from "../src/sim/bathing";
import { NPC_LOD_IDS } from "../src/view/backgroundNpcs";
import { ModelLibrary } from "../src/view/models";
import { lineBlocked, occluders } from "../src/view/occlusion";
import { CEILING_Y, forwardOf, ORBIT_DRAG_RATE, rightOf, shoulderPose, obstaclesFor } from "../src/view/shoulder";
import { startRigEntry } from "./helpers/rigEntry";
import { loadBathTiles } from "./helpers/bathTiles";
import { SoleTravel } from "./helpers/soleTravel";
import { childAsksGuardian, duckDrinksMilk1 } from "./helpers/route";
import { Sim } from "./helpers/sim";

const visitor = BATH_VISITORS.find(v => v.id === "tub")!;
const besideBather = { x: visitor.pos.x + .66, z: visitor.pos.z + .01 };
const acrossBath = 2.474;
const plunge = plungeAccess(LEVEL);
const ramp = { x: (plunge.left + plunge.right) / 2, z: plunge.innerLip };
type Screen = "desktop" | "portrait" | "largePortrait" | "landscape";
const world = new ModelLibrary(new GLTFLoader().register(() => ({
  name: "skip_image_decode", loadTexture: async () => new Texture(),
})));

beforeAll(async () => {
  for (const id of ["sento_environment", "npc_bath_standing", ...NPC_LOD_IDS,
    "bath_stool", "wash_basin", "bath_stool_lod_medium", "bath_stool_lod_far",
    "wash_basin_lod_medium", "wash_basin_lod_far"]) {
    const bytes = readFileSync(new URL(`../public/models/${id}.glb`, import.meta.url));
    await world.parse(id, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  }
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function atBath(id: HumanId, pos: Vec2, screen: Screen = "desktop", clothed = false, placeAtStart = false) {
  const entry = await startRigEntry(id, state => {
    if (id === "child") {
      const sim = new Sim();
      duckDrinksMilk1(sim);
      childAsksGuardian(sim);
      if (!placeAtStart) {
        const w = LEVEL.waypoints;
        sim.walk([w.bathMid, w.tubNorth, w.eastAisle, {x: pos.x, z: w.eastAisle.z}, pos]);
      }
      expect(sim.state.lastCheckpoint).toBe("escortJoined");
      Object.assign(state, sim.state);
    }
    if (id === "adult" || placeAtStart) {
      state.player.pos = {...pos};
      state.player.zone = zoneOf(LEVEL,pos);
    }
    if (clothed) state.player.clothing = "clothed";
  });
  entry.scene.useModels(world);
  const g = entry.scene as unknown as { scene: Scene; camera: PerspectiveCamera;
    chars: Record<HumanId, Group>; rings: Record<HumanId, Mesh>; worldEnvironment: { active: boolean } };
  expect(g.worldEnvironment.active).toBe(true);
  expect(g.scene.getObjectByName("bath_visitor_tub")!.getObjectByName("visitor_high")).toBeDefined();
  const app = entry.elements.get("app")!;
  const canvas = entry.scene.renderer.domElement;
  Object.assign(canvas, { setPointerCapture() {}, releasePointerCapture() {} });
  const sizes = { desktop: [1280,720], portrait: [390,844], largePortrait: [414,896], landscape: [844,390] } as const;
  [app.clientWidth,app.clientHeight] = sizes[screen];
  Object.assign(canvas, { clientWidth: app.clientWidth, clientHeight: app.clientHeight });
  Object.assign(window, { innerWidth: app.clientWidth, innerHeight: app.clientHeight });
  window.dispatchEvent(new Event("resize"));
  entry.frame();
  const touch = screen !== "desktop";
  if (touch) {
    window.dispatchEvent(Object.assign(new Event("pointerdown"), {pointerType: "touch"}));
    for (let i = 0; i < 20; i++) entry.frame();
  }
  expect(g.camera.aspect).toBeCloseTo(app.clientWidth / app.clientHeight);
  expect(g.camera.fov).toBe(app.clientWidth < app.clientHeight ? 65 : 55);
  const drag = (dx: number, dy: number) => {
    const pointer = (type: string, x: number, y: number) => canvas.dispatchEvent(Object.assign(new Event(type),
      {pointerType: touch ? "touch" : "mouse", pointerId: 1, button: 2, clientX: x, clientY: y}));
    const startX = app.clientWidth * .8;
    pointer("pointerdown", startX, 150);
    pointer("pointermove", startX + dx, 150 + dy);
    pointer("pointerup", startX + dx, 150 + dy);
  };
  const turn = (angle: number) => {
    const pixels = angle / (touch ? -TOUCH_LOOK_RATE : ORBIT_DRAG_RATE);
    const steps = Math.max(1, Math.ceil(Math.abs(pixels) / (app.clientWidth * .18)));
    for (let i = 0; i < steps; i++) drag(pixels / steps, 0);
  };
  const stick = (direction: number, horizontal = 0) => {
    const pad = entry.elements.get("touch")!.find("touch-pad")!;
    const rect = pad.getBoundingClientRect();
    pad.dispatchEvent(Object.assign(new Event(direction === 0 && horizontal === 0 ? "pointerup" : "pointerdown"), {
      pointerType: "touch", pointerId: 2, clientX: rect.left + rect.width / 2 + horizontal * STICK_RADIUS,
      clientY: rect.top + rect.height / 2 + direction * STICK_RADIUS,
    }));
  };
  const inspect = (label: string) => {
    const view = entry.frame();
    g.scene.updateMatrixWorld(true);
    g.camera.updateMatrixWorld();
    expect(g.chars[id].visible && entry.root.visible && g.rings[id].visible).toBe(true);
    const opaque = occluders(g.scene, [g.chars[id], g.rings[id], entry.towel]);
    const pos = view.characters[id].pos;
    const skin = entry.root.getObjectByName(view.characters[id].clothing === "clothed" ? "outfit_clothed" : "outfit_bath");
    if (!(skin instanceof SkinnedMesh) || !skin.visible) throw new Error("The selected outfit must be drawn");
    const ray = new Raycaster();
    expectClearNearPlane(g.camera, opaque, label);
    const withPlayer = [...opaque, ...occluders(g.chars[id]), ...occluders(entry.towel)];
    const visibleFromEye = (point: Vector3, blockers = opaque) => {
      const ndc = point.clone().project(g.camera);
      return Math.abs(ndc.x) < .97 && Math.abs(ndc.y) < .97 && Math.abs(ndc.z) < 1 &&
        !lineBlocked(blockers, g.camera.position, point);
    };
    const point = (name: string) => entry.root.getObjectByName(name)!.getWorldPosition(new Vector3());
    const body = ["head", "hips", "foot_l", "foot_r"].map(name => visibleFromEye(point(name)));
    skin.computeBoundingSphere();
    const footInFront = visibleShoe(skin, g.camera, opaque);
    const nearby = ([[.28,0],[-.28,0],[0,.28],[0,-.28]] as const).filter(([dx,dz]) => {
      const p = {x: pos.x + dx, z: pos.z + dz};
      const floor = bathFooting(LEVEL,p).ground;
      ray.set(new Vector3(p.x, floor + .09, p.z), new Vector3(0,-1,0));
      ray.far = .16;
      const tile = ray.intersectObjects(opaque, false)[0];
      return tile && Math.abs(tile.point.y - floor) < .075 &&
        visibleFromEye(tile.point.clone().add(new Vector3(0,.025,0)), withPlayer);
    }).length;
    const ring = g.rings[id];
    const rim = ring.geometry.getAttribute("position");
    const ringPoints = [0,4,8,12,16,20,24,28].map(i =>
      visibleFromEye(ring.localToWorld(new Vector3().fromBufferAttribute(rim,i)), withPlayer));
    if (bathFooting(LEVEL,pos).ground < -.2) {
      expect.soft(ringPoints.filter((visible, i) => visible && i % 2 === 0).length, label + " position ring").toBeGreaterThanOrEqual(2);
    }
    expect.soft(body, label).toEqual([true,true,true,true]);
    expect.soft(footInFront, label + " lower leg or foot surface").toBe(true);
    expect.soft(nearby, label).toBeGreaterThanOrEqual(2);
    return { pos, aim: g.camera.getWorldDirection(new Vector3()), depth: view.waterDepth,
      ringSamples: ringPoints.filter(Boolean).length };
  };
  const frameGeometry = () => {
    g.scene.updateMatrixWorld(true);
    // Rendering this animated rig disables frustum culling. CPU raycasts
    // still consult a bounding sphere, which must enclose this pose.
    g.chars[id].traverseVisible(part => {
      if (part instanceof SkinnedMesh) part.computeBoundingSphere();
    });
    const floorMeshes = occluders(g.scene, [g.chars[id], g.rings[id], entry.towel]);
    expectClearNearPlane(g.camera, floorMeshes, "footing view");
    const blockers = [...floorMeshes, ...occluders(g.chars[id]), ...occluders(entry.towel)];
    const ray = new Raycaster(), down = new Vector3(0,-1,0);
    const floorPoint = (p: Vec2) => {
      const floor = bathFooting(LEVEL, p).ground;
      ray.set(new Vector3(p.x, floor + .09, p.z), down);
      ray.far = .16;
      const tile = ray.intersectObjects(floorMeshes, false)[0];
      return tile && Math.abs(tile.point.y - floor) <= .075 ? tile.point : null;
    };
    const projectSurface = (point: Vector3) => {
      const actual = point.clone(); actual.y += .025;
      const ndc = actual.clone().project(g.camera);
      if (Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z)) >= 1 ||
        lineBlocked(blockers, g.camera.position, actual)) return null;
      const surface = point.clone().project(g.camera);
      return Math.max(Math.abs(surface.x), Math.abs(surface.y), Math.abs(surface.z)) < 1 ? surface : null;
    };
    const visibleTiles = (points: Vec2[], toSurface = false) => points.filter(p => {
      const point = floorPoint(p);
      return point && projectSurface(point) && (!toSurface || !lineBlocked(blockers, g.camera.position, point));
    }).length;
    return {floorPoint, projectSurface, visibleTiles, blockers: floorMeshes};
  };
  return { ...entry, camera: g.camera, worldScene: g.scene, turn, stick, drag, inspect, frameGeometry };
}

// Joints can be hidden even when the toe is visible. Check the posed shoe
// against the first triangle of the outfit as well as the opaque world.
function visibleShoe(skin: SkinnedMesh, camera: PerspectiveCamera, blockers: Mesh[], foot?: "foot_l" | "foot_r") {
  const joints = skin.geometry.getAttribute("skinIndex");
  const feet = skin.skeleton.bones.flatMap((bone, i) => (foot ? bone.name === foot : /^foot_/.test(bone.name)) ? [i] : []);
  const ray = new Raycaster(), surface = new Vector3(), direction = new Vector3();
  for (let i = 0; i < joints.count; i++) {
    if (!feet.includes(joints.getX(i))) continue;
    skin.localToWorld(skin.getVertexPosition(i, surface));
    const p = direction.copy(surface).project(camera);
    if (Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) >= 1) continue;
    direction.subVectors(surface, camera.position);
    ray.far = direction.length() + .01;
    ray.set(camera.position, direction.normalize());
    const first = ray.intersectObject(skin, false)[0];
    if (first && first.point.distanceTo(surface) < .02 && !lineBlocked(blockers, camera.position, surface)) return true;
  }
  return false;
}

function projectedJoint(entry: Awaited<ReturnType<typeof atBath>>, name: string) {
  return entry.root.getObjectByName(name)!.getWorldPosition(new Vector3()).project(entry.camera);
}

function expectClearNearPlane(camera: PerspectiveCamera, opaque: Mesh[], label: string) {
  const ray = new Raycaster();
  for (const u of [-1, 1]) for (const v of [-1, 1]) {
    const corner = new Vector3(u, v, -1).unproject(camera);
    const delta = corner.sub(camera.position);
    ray.far = delta.length();
    ray.set(camera.position, delta.normalize());
    expect(ray.intersectObjects(opaque, false), label + " near plane").toHaveLength(0);
  }
}

function expectClearTravel(entry: Awaited<ReturnType<typeof atBath>>, from: Vector3) {
  const eye = entry.camera.position;
  expect(eye.y).toBeLessThanOrEqual(CEILING_Y - .15 + 1e-8);
  const travel = eye.clone().sub(from);
  const length = travel.length();
  if (length === 0) return;
  entry.worldScene.updateMatrixWorld(true);
  const ray = new Raycaster(from, travel.normalize(), 0, length);
  const hits = ray.intersectObjects(occluders(entry.worldScene), false);
  expect(hits.map(hit => hit.object.name), `lens path ${from.toArray()} to ${eye.toArray()}`).toHaveLength(0);
}

function meshCoverage(skin: SkinnedMesh, camera: PerspectiveCamera, names: string[]) {
  const counts = new Map(names.map(name => [name, { inside: 0, total: 0 }]));
  const joints = skin.geometry.getAttribute("skinIndex");
  const vertex = new Vector3();
  skin.updateWorldMatrix(true, false);
  const clip = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(skin.matrixWorld);
  let inside = 0;
  for (let i = 0; i < joints.count; i++) {
    const p = skin.getVertexPosition(i, vertex).applyMatrix4(clip);
    const inFrame = Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) < 1;
    if (inFrame) inside++;
    const count = counts.get(skin.skeleton.bones[joints.getX(i)]!.name);
    if (count) {
      count.total++;
      if (inFrame) count.inside++;
    }
  }
  counts.set("whole outfit", { inside, total: joints.count });
  return Object.fromEntries(counts);
}

const nearFloor = (p: Vec2) => Array.from({length: 8}, (_,i) => ({
  x: p.x + .32 * Math.cos(i * Math.PI / 4), z: p.z + .32 * Math.sin(i * Math.PI / 4),
}));

// Sample the actual landing across its width, on the lip, the level top and the next slope.
const rampStrip = (from: number, to: number) => [.15,.5,.85].flatMap(across =>
  [.15,.5,.85].map(along => ({x: plunge.left + across * (plunge.right - plunge.left), z: from + along * (to-from)})));
const approachSurfaces = {
  innerLip: rampStrip(plunge.innerLip - .035, plunge.innerLip + .035),
  top: rampStrip(plunge.innerLip, plunge.outerLip),
  slope: rampStrip(plunge.inside, plunge.innerLip),
  drySlope: rampStrip(plunge.outerLip, plunge.outside),
};

describe("bath footing in the rendered shoulder view", () => {
  const doorX = LEVEL.waypoints.changingIn.x;
  const stride = 1/24; // One walking frame at 60 Hz.
  describe("adult stride across the cold bath rim", () => {
    let tiles: Awaited<ReturnType<typeof loadBathTiles>>;
    beforeAll(async () => { tiles = await loadBathTiles(); });
    const paths = [true,false].flatMap(clothed => [6.47,6.62,6.77].flatMap(startZ =>
      [false,true].map(pause => ({clothed,startZ,pause}))));

    it.each(paths)("carries the body over the rim from $startZ (clothed $clothed, pause $pause)", async ({clothed,startZ,pause}) => {
      const scene = await atBath("adult",{x:ramp.x,z:startZ},"desktop",clothed);
      const skin = scene.root.getObjectByName(clothed ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
      expect(skin.visible).toBe(true);
      scene.worldScene.updateMatrixWorld(true);
      const vertex = (i: number) => skin.getVertexPosition(i,new Vector3()).applyMatrix4(skin.matrixWorld);
      const indices = skin.geometry.getAttribute("skinIndex");
      const group = (name: string) => Array.from({length:indices.count},(_,i) => i)
        .filter(i => skin.skeleton.bones[indices.getX(i)]!.name === name);
      const bone = (name: string) => scene.root.getObjectByName(name)!.getWorldPosition(new Vector3());
      const head = group("head");
      const feet = (["l","r"] as const).map(side => ({
        side, sole: group("foot_"+side).filter(i => scene.root.worldToLocal(vertex(i)).y < .028),
        travel: new SoleTravel(),
      }));
      expect(head.length).toBeGreaterThan(0);
      for (const foot of feet) expect(foot.sole.length).toBeGreaterThan(10);

      scene.key("KeyE");
      for (let i=0; i<91; i++) scene.frame();
      scene.turn(Math.PI/2);
      for (let i=0; i<60; i++) scene.frame();
      const poses: {onBank: boolean; onRim: boolean; hip: number; crown: number; knees: number[]}[] = [];
      const supports = new Set<string>();
      let minSole = Infinity, maxSupportGap = -Infinity, minKneeGap = Infinity;
      let z = startZ, depth = 0;
      const measure = () => {
        const view = scene.frame();
        z = view.focus.z;
        depth = view.waterDepth;
        scene.worldScene.updateMatrixWorld(true);
        const onBank = z >= plunge.inside && z <= plunge.outside;
        const gaps: number[] = [];
        const knees = feet.map(({side,sole,travel},i) => {
          const shin = bone("shin_"+side);
          const points = sole.map(vertex);
          const gap = Math.min(...points.map(p => p.y-tiles.height(p)));
          gaps.push(gap);
          travel.record(Math.abs(gap)<.004 ? i : -1,points);
          if (onBank) minKneeGap = Math.min(minKneeGap,shin.y-tiles.height(shin));
          return bone("thigh_"+side).sub(shin).angleTo(bone("foot_"+side).sub(shin))*180/Math.PI;
        });
        minSole = Math.min(minSole,...gaps);
        maxSupportGap = Math.max(maxSupportGap,Math.min(...gaps));
        if (onBank) {
          for (const [i,foot] of feet.entries()) {
            if (Math.abs(gaps[i]!)<.004 && gaps[1-i]!>.015) supports.add(foot.side);
          }
        }
        const onRim = z >= plunge.innerLip && z <= plunge.outerLip;
        poses.push({onBank,onRim,hip:bone("hips").y,crown:Math.max(...head.map(i => vertex(i).y)),knees});
      };

      scene.input("KeyW","keydown");
      let paused = false;
      for (let i=0; i<180 && z>plunge.inside-.22; i++) {
        measure();
        if (pause && !paused && z>=plunge.innerLip && z<=plunge.outerLip) {
          paused = true;
          scene.input("KeyW","keyup");
          const stoppedZ = z;
          for (let j=0; j<70; j++) measure();
          expect(z).toBe(stoppedZ);
          scene.input("KeyW","keydown");
        }
      }
      expect(paused).toBe(pause);
      expect(depth).toBeCloseTo(.48,2);
      scene.input("KeyW","keyup");
      scene.input("KeyS","keydown");
      for (let i=0; i<240 && z<startZ; i++) measure();
      scene.input("KeyS","keyup");
      expect(z).toBeGreaterThanOrEqual(startZ);
      expect(depth).toBe(0);
      for (let i=0; i<70; i++) measure();

      let rimWindows = 0;
      for (const [i,p] of poses.entries()) {
        if (!p.onBank) continue;
        expect(Math.min(...p.knees)).toBeGreaterThan(45);
        expect(Math.max(...p.knees)).toBeLessThan(170);
        const last = poses[i-1];
        if (!last?.onBank) continue;
        expect(Math.max(Math.abs(p.hip-last.hip),Math.abs(p.crown-last.crown))).toBeLessThan(.075);
        expect(Math.max(...p.knees.map((k,j) => Math.abs(k-last.knees[j]!)))).toBeLessThan(22);
        if (i>=3 && poses.slice(i-3,i+1).every(s => s.onRim)) {
          const first = poses[i-3]!;
          expect(Math.max(Math.abs(p.hip-first.hip),Math.abs(p.crown-first.crown))).toBeLessThan(.15);
          rimWindows++;
        }
      }
      expect(rimWindows).toBeGreaterThan(0);
      expect(supports.size).toBe(2);
      expect(minKneeGap).toBeGreaterThan(0);
      expect(minSole).toBeGreaterThan(-.012);
      expect(maxSupportGap).toBeLessThan(.015);
      for (const {travel} of feet) {
        expect(travel.frameMax).toBeLessThan(.006);
        expect(travel.stanceMax).toBeLessThan(.015);
      }
    });
  });
  it.each([
    ["portrait", true, doorX, 1], ["portrait", false, doorX, 1],
    ["largePortrait", true, doorX, 1], ["largePortrait", false, doorX, 1],
    ["landscape", true, doorX, 1], ["landscape", false, doorX, 1],
    ["portrait", true, doorX - .04, 1], ["portrait", false, doorX, -1],
  ] as const)("tracks a continuous doorway drag on %s (clothed %s, X %d, direction %d)", async (screen, clothed, x, sign) => {
    const scene = await atBath("adult", {x, z: .60}, screen, clothed);
    scene.key("KeyE");
    expect(scene.frame().wipe).toBeGreaterThan(0);
    for (let i = 0; i < 90; i++) scene.frame();
    scene.turn(Math.PI / 2);
    scene.stick(-1);
    for (let i = 0; i < 36; i++) scene.frame();
    scene.stick(0);
    for (let i = 0; i < 60; i++) expect(scene.frame().focus.z).toBeCloseTo(-.90, 5);

    const canvas = scene.scene.renderer.domElement;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const pointer = (type: string, travel: number) => canvas.dispatchEvent(Object.assign(new Event(type), {
      pointerType: "touch", pointerId: 1, clientX: width * .8 - sign * travel, clientY: 200,
    }));
    const geometry = scene.frameGeometry();
    const tiles = [-.6,-.2,.1,.45].flatMap(z => [-.35,0,.35].map(dx =>
      geometry.floorPoint({x: doorX + dx, z})!));
    const landmark = geometry.floorPoint({x: doorX + .35, z: .10})!;
    const skin = scene.root.getObjectByName(clothed ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
    const joints = ["head","foot_l","foot_r"];
    const bones = skin.geometry.getAttribute("skinIndex");
    const vertices = joints.map(name => {
      const index = skin.skeleton.bones.findIndex(b => b.name === name);
      return Array.from({length: bones.count}, (_,i) => i).filter(i => bones.getX(i) === index);
    });
    const sample = () => {
      const now = scene.frameGeometry();
      for (const name of joints) {
        const point = scene.root.getObjectByName(name)!.getWorldPosition(new Vector3());
        expect(lineBlocked(now.blockers,scene.camera.position,point),name).toBe(false);
      }
      return {eye: scene.camera.position.clone(), head: projectedJoint(scene, "head"), blockers: now.blockers,
        tiles: tiles.map(now.projectSurface), landmark: now.projectSurface(landmark),
        body: vertices.map(ids => ids.map(i => skin.getVertexPosition(i, new Vector3())
          .applyMatrix4(skin.matrixWorld).project(scene.camera)))};
    };
    const pixels = (a: Vector3, b: Vector3) => Math.hypot((a.x-b.x)*width/2, (a.y-b.y)*height/2);
    let prev = sample(), offset = 0;
    pointer("pointerdown", 0);
    for (const end of [77,63]) {
      while (offset !== end) {
        const from = offset;
        offset += Math.sign(end - offset);
        pointer("pointermove", offset);
        const pos = scene.frame().focus;
        expect(pos.x).toBeCloseTo(x, 5);
        expect(pos.z).toBeCloseTo(-.9, 5);
        expectClearTravel(scene, prev.eye);
        const next = sample();
        for (const [j,points] of next.body.entries()) {
          expect(points.every(p => Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z)) < 1),
            joints[j] + " at " + offset).toBe(true);
          expect(Math.max(...points.map((p,i) => pixels(p,prev.body[j]![i]!))), joints[j]).toBeLessThan(12);
        }
        const common = next.tiles.flatMap((p,i) => p && prev.tiles[i] ? [pixels(p,prev.tiles[i]!)] : []);
        expect(common.length).toBeGreaterThan(0);
        expect(Math.max(...common)).toBeLessThan(12);
        expect(next.eye.distanceTo(prev.eye)).toBeLessThan(.05);
        expect(pixels(next.head,prev.head)).toBeLessThan(12);
        if (Math.min(from,offset) === 70 && sign === 1 && x === doorX) {
          expect(next.landmark).not.toBeNull();
          expect(prev.landmark).not.toBeNull();
          expect(pixels(next.landmark!,prev.landmark!)).toBeLessThan(12);
          for (const name of ["foot_l","foot_r"] as const) {
            expect(visibleShoe(skin, scene.camera, next.blockers, name), name).toBe(true);
          }
        }
        prev = next;
      }
    }
    pointer("pointerup", offset);
  });

  describe("adult footing after a doorway reversal", () => {
    const mat = LEVEL.decor.find(d => d.kind === "mat")!;
    let surfaceAt: Awaited<ReturnType<typeof loadBathTiles>>["height"], tileAt: typeof surfaceAt;
    beforeAll(async () => {
      const area = new Box3(new Vector3(doorX-1,-.1,-3), new Vector3(doorX+1,.1,3));
      surfaceAt = (await loadBathTiles(area)).height;
      tileAt = (await loadBathTiles(area, "environment_static__straw")).height;
    });
    it.each([true,false].flatMap(clothed => [0,1,2,3,4,5,6,7,8,12].map(back => ({clothed,back}))))(
      "keeps the actual outfit above the floor after $back backward frames (clothed $clothed)", async ({clothed,back}) => {
        const scene = await atBath("adult", {x: doorX,z: .60}, "desktop", clothed);
        const skin = scene.root.getObjectByName(clothed ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
        const joints = skin.geometry.getAttribute("skinIndex");
        const groups = Array.from({length: joints.count}, (_,i) => skin.skeleton.bones[joints.getX(i)]!.name);
        const vertex = (i: number, p = new Vector3()) => skin.getVertexPosition(i,p).applyMatrix4(skin.matrixWorld);
        scene.worldScene.updateMatrixWorld(true);
        const soles = ["foot_l","foot_r"].map(name => {
          const ids = groups.flatMap((bone,i) => bone === name && scene.root.worldToLocal(vertex(i)).y < .028 ? [i] : []);
          expect(ids.length).toBeGreaterThan(10);
          return {ids, travel: new SoleTravel()};
        });
        const hips = scene.root.getObjectByName("hips")!;
        const frames = (n: number) => { for (let i=0; i<n; i++) scene.frame(); };
        const walk = (key: string, n: number) => {
          scene.input(key,"keydown");
          frames(n);
          scene.input(key,"keyup");
        };
        scene.key("KeyE");
        expect(scene.frame().wipe).toBeGreaterThan(0);
        frames(90);
        scene.turn(Math.PI/2);
        walk("KeyA",1); frames(60);
        walk("KeyW",36); frames(60);
        scene.turn(Math.PI); frames(60);
        walk("KeyW",16); frames(60);

        // Cast against the drawn surfaces at each vertex. The dry mat is a
        // non-blocking floor detail: measure its top and the solid tile below it.
        const p = new Vector3();
        const sample = () => {
          scene.worldScene.updateMatrixWorld(true);
          let crown = -Infinity, body = Infinity, shoe = Infinity, cover = 0;
          for (let i=0; i<groups.length; i++) {
            vertex(i,p);
            const part = groups[i]!;
            if (part === "head") crown = Math.max(crown,p.y);
            // Only vertices near the floor can meet the tile or the drying mat.
            if (p.y >= .15) continue;
            const gap = p.y - surfaceAt(p);
            if (part === "foot_l" || part === "foot_r") {
              shoe = Math.min(shoe,p.y-tileAt(p));
              cover = Math.max(cover,-gap);
            } else {
              body = Math.min(body,gap);
            }
          }
          soles.forEach(({ids,travel},side) => {
            const points = ids.map(i => vertex(i));
            const contact = Math.min(...points.map(v => v.y-tileAt(v)));
            travel.record(Math.abs(contact) < .004 ? side : -1, points);
          });
          expect(body).toBeGreaterThan(-.001);
          expect(shoe).toBeGreaterThan(-.001);
          expect(cover).toBeLessThan(mat.height+.001);
          return {hip: hips.getWorldPosition(p).y, crown};
        };
        let prev = sample(), z = -.9 + 16*stride;
        const standing = prev.hip;
        const observe = (n: number, direction: number) => {
          for (let i=0; i<n; i++) {
            const view = scene.frame();
            z += direction*stride;
            expect(view.waterDepth).toBe(0);
            expect(view.focus.x).toBeCloseTo(doorX-stride,5);
            expect(view.focus.z).toBeCloseTo(z,5);
            const pose = sample();
            expect(pose.hip).toBeGreaterThan(standing*.7);
            expect(Math.abs(pose.hip-prev.hip)).toBeLessThan(.06);
            expect(Math.abs(pose.crown-prev.crown)).toBeLessThan(.06);
            prev = pose;
          }
        };
        if (back) {
          scene.input("KeyS","keydown"); observe(back,-1); scene.input("KeyS","keyup");
        }
        scene.input("KeyW","keydown"); observe(24,1); scene.input("KeyW","keyup");
        observe(60,0);
        const still = prev;
        observe(2,0);
        expect(prev.hip).toBeCloseTo(still.hip,4);
        scene.input("KeyW","keydown"); observe(8,1); scene.input("KeyW","keyup");
        for (const {travel} of soles) {
          expect(travel.frames).toBeGreaterThan(15);
          expect(travel.frameMax).toBeLessThan(.006);
          expect(travel.stanceMax).toBeLessThan(.015);
        }
      });
  });

  it.each([
    ["desktop", true, doorX - stride, 0], ["desktop", false, doorX - stride, 0],
    ["desktop", true, 1.37, 0], ["desktop", true, doorX, 0], ["desktop", true, 1.43, 0],
    ["portrait", true, doorX - stride, 0], ["landscape", true, doorX - stride, 0],
    ["desktop", true, doorX - stride, -10], ["desktop", true, 1.43, 10],
  ] as const)("follows a forward doorway return (%s, clothed %s, X %d, turn %d°)", async (screen, clothed, laneX, angle) => {
    const scene = await atBath("adult", {x: laneX + stride, z: .60}, screen, clothed);
    const skin = scene.root.getObjectByName(clothed ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
    const {clientWidth: width, clientHeight: height} = scene.scene.renderer.domElement;
    const hold = (key: "KeyW" | "KeyA" | "KeyS", down: boolean) => {
      if (screen === "desktop") scene.input(key, down ? "keydown" : "keyup");
      else if (!down) scene.stick(0);
      else if (key === "KeyA") scene.stick(0, -1);
      else scene.stick(key === "KeyW" ? -1 : 1);
    };
    scene.key("KeyE");
    expect(scene.frame().wipe).toBeGreaterThan(0);
    for (let i = 0; i < 90; i++) scene.frame();
    scene.turn(Math.PI / 2);
    hold("KeyA", true);
    let pos = scene.frame().characters.adult.pos;
    hold("KeyA", false);
    expect(pos.x).toBeCloseTo(laneX, 5);
    for (let i = 0; i < 60; i++) scene.frame();

    const joints = ["head", "foot_l", "foot_r"];
    const jointPositions = () => joints.map(name => scene.root.getObjectByName(name)!.getWorldPosition(new Vector3()));
    const project = (p: Vector3) => p.clone().project(scene.camera);
    const pixels = (a: Vector3, b: Vector3) => Math.hypot((a.x-b.x)*width/2, (a.y-b.y)*height/2);
    const geometry = scene.frameGeometry();
    // Fix the real tile intersections once, so both frames track the same surface.
    const tiles = [-1.5,-.9,-.45,0,.45,.9,1.5].flatMap(z => [-.24,0,.24].map(dx =>
      geometry.floorPoint({x: doorX + dx, z}))).filter((p): p is Vector3 => p !== null);
    let previousTiles = tiles.map(geometry.projectSurface);
    let previousJoints = jointPositions(), previousBody = previousJoints.map(project);
    const previousEye = scene.camera.position.clone();
    let forward = forwardOf(0);
    const landingPoints = (sign: number, widths: number[]) =>
      [.30,.55,.80].flatMap(d => widths.map(dx => ({
        x: pos.x + sign * forward.x * d - forward.z * dx,
        z: pos.z + sign * forward.z * d + forward.x * dx,
      })));

    const observe = (frames: number, direction: number, phase: "walk" | "return" | "rest" | "cross" = "walk") => {
      for (let i = 0; i < frames; i++) {
        const last = pos;
        pos = scene.frame().characters.adult.pos;
        expect(pos.x).toBeCloseTo(last.x + forward.x * stride * direction, 5);
        expect(pos.z).toBeCloseTo(last.z + forward.z * stride * direction, 5);
        expectClearTravel(scene, previousEye);
        expect(scene.camera.position.distanceTo(previousEye)).toBeLessThan(2 * stride);
        previousEye.copy(scene.camera.position);
        const now = scene.frameGeometry();
        const projectedTiles = tiles.map(now.projectSurface);
        const common = projectedTiles.flatMap((p, j) => p && previousTiles[j] ? [pixels(p, previousTiles[j]!)] : []);
        expect(common.length).toBeGreaterThan(0);
        expect(Math.max(...common)).toBeLessThan(height * .04);
        previousTiles = projectedTiles;

        const world = jointPositions(), body = world.map(project);
        const mesh = meshCoverage(skin, scene.camera, joints);
        for (const [j, name] of joints.entries()) {
          expect(mesh[name]!.inside, name).toBe(mesh[name]!.total);
          expect(lineBlocked(now.blockers, scene.camera.position, world[j]!), name).toBe(false);
          // Separate camera motion from the bend of the hips on a quick reversal.
          expect(pixels(project(previousJoints[j]!), previousBody[j]!), name).toBeLessThan(height * .04);
          expect(pixels(body[j]!, previousBody[j]!), name).toBeLessThan(height * .055);
        }
        previousJoints = world;
        previousBody = body;
        const sign = direction < 0 ? -1 : 1;
        const inner = now.visibleTiles(landingPoints(sign, [-.22,0,.22]));
        const radius = CHARACTER_RADIUS.adult;
        const landing = phase === "cross" ? inner + now.visibleTiles(landingPoints(sign, [-radius,radius])) : inner;
        const near = now.visibleTiles(nearFloor(pos));
        expect(landing).toBeGreaterThanOrEqual(2);
        expect(near).toBeGreaterThanOrEqual(2);
        if (phase === "return" || (phase === "rest" && i === frames - 1)) {
          for (const foot of ["foot_l", "foot_r"] as const) {
            expect(visibleShoe(skin, scene.camera, now.blockers, foot), foot).toBe(true);
          }
        }
        const aim = scene.camera.getWorldDirection(new Vector3());
        const alignment = (aim.x * forward.x + aim.z * forward.z) / Math.hypot(aim.x, aim.z);
        expect(alignment).toBeGreaterThan(Math.cos(Math.PI / 180));
      }
    };
    hold("KeyW", true);
    observe(36, 1);
    hold("KeyW", false);
    expect(pos.z).toBeCloseTo(-.90, 5);
    observe(60, 0);
    const yaw = Math.PI + angle * Math.PI / 180;
    scene.turn(yaw);
    forward = forwardOf(yaw);
    for (let i = 0; i < 60; i++) scene.frame();
    previousEye.copy(scene.camera.position);
    previousTiles = tiles.map(scene.frameGeometry().projectSurface);
    previousJoints = jointPositions();
    previousBody = previousJoints.map(project);
    hold("KeyW", true);
    observe(16, 1, "return");
    hold("KeyW", false);
    expect(pos.z).toBeCloseTo(-.90 + 16 * stride * forward.z, 5);
    const stoppedEye = scene.camera.position.clone();
    observe(60, 0, "rest");
    expect(scene.camera.position.distanceTo(stoppedEye)).toBeLessThan(.002);
    hold("KeyS", true);
    observe(4, -1);
    hold("KeyS", false);
    hold("KeyW", true);
    observe(24, 1, "cross");
    hold("KeyW", false);
    expect(pos.z).toBeCloseTo(-.90 + 36 * stride * forward.z, 5);
  }, 90000);

  it.each([true, false])("keeps the dry sideways crossing in landscape touch view (clothed %s)", async clothed => {
    const scene = await atBath("adult", {x: LEVEL.waypoints.changingIn.x, z: .60}, "landscape", clothed);
    const skin = scene.root.getObjectByName(clothed ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
    scene.key("KeyE");
    expect(scene.frame().wipe).toBeGreaterThan(0);
    for (let i = 0; i < 90; i++) scene.frame();
    scene.turn(Math.PI);
    scene.stick(0, -1);
    let pos = scene.frame().characters.adult.pos;
    for (let i = 1; i < 14; i++) pos = scene.frame().characters.adult.pos;
    expect(pos.z).toBeCloseTo(1/60, 5);
    const eye = scene.camera.position.clone();
    pos = scene.frame().characters.adult.pos;
    expect(pos.z).toBeCloseTo(-.025, 5);
    expectClearTravel(scene, eye);
    const crossing = eye.distanceTo(scene.camera.position);
    expect(crossing).toBeLessThan(.08);
    scene.stick(0);
    eye.copy(scene.camera.position);
    for (let i = 0; i < 60; i++) scene.frame();
    expect(eye.distanceTo(scene.camera.position)).toBeLessThan(.002);
    const geometry = scene.frameGeometry();
    const names = ["head", "hips", "foot_l", "foot_r"];
    const m = meshCoverage(skin, scene.camera, names);
    for (const name of ["hips","foot_l","foot_r"]) expect(m[name]!.inside, name).toBe(m[name]!.total);
    expect(m.head!.inside / m.head!.total).toBeGreaterThan(.99);
    const floor = geometry.visibleTiles(nearFloor(pos));
    expect(floor).toBeGreaterThanOrEqual(2);
    expect(visibleShoe(skin, scene.camera, geometry.blockers, "foot_l")).toBe(true);
    scene.turn(7 * Math.PI/180);
    for (let i = 0; i < 60; i++) scene.frame();
    const right = visibleShoe(skin, scene.camera, scene.frameGeometry().blockers, "foot_r");
    expect(right).toBe(true);
  });

  const coldRimTurn = async (screen: "portrait" | "largePortrait" | "landscape") => {
    const scene = await atBath("adult", {x: ramp.x, z: 5.01}, screen, true);
    scene.turn(Math.PI / 2);
    scene.stick(-1);
    let pos = scene.frame().characters.adult.pos;
    for (let i = 0; i < 120 && pos.z > 4.05; i++) pos = scene.frame().characters.adult.pos;
    scene.stick(0);
    expect(pos.z).toBeCloseTo(4.0469, 4);
    const skin = scene.root.getObjectByName("outfit_clothed") as SkinnedMesh;
    let heading = -123;
    scene.turn(heading * Math.PI / 180);
    for (let i = 0; i < 60; i++) scene.frame();
    const minimum = {left: 1, right: 1, head: 1, hips: 1, innerLip: 9, top: 9, slope: 9, drySlope: 9, floor: 8};
    const previousEye = scene.camera.position.clone();
    let peakEye = 0, peakShoePixels = 0;
    const previousFoot = projectedJoint(scene, "foot_l");
    const canvas = scene.scene.renderer.domElement;
    const measure = () => {
      scene.frame();
      expectClearTravel(scene, previousEye);
      peakEye = Math.max(peakEye, previousEye.distanceTo(scene.camera.position));
      previousEye.copy(scene.camera.position);
      const foot = projectedJoint(scene, "foot_l");
      peakShoePixels = Math.max(peakShoePixels, Math.hypot((foot.x - previousFoot.x) * canvas.clientWidth / 2,
        (foot.y - previousFoot.y) * canvas.clientHeight / 2));
      previousFoot.copy(foot);
      const {visibleTiles: visible, blockers} = scene.frameGeometry();
      for (const foot of ["foot_l", "foot_r"] as const) {
        expect(visibleShoe(skin, scene.camera, blockers, foot), `${foot} surface at ${heading}°`).toBe(true);
      }
      const m = meshCoverage(skin, scene.camera, ["head","hips","foot_l","foot_r"]);
      const ratio = (name: string) => m[name]!.inside / m[name]!.total;
      const sample = {left: ratio("foot_l"), right: ratio("foot_r"), head: ratio("head"), hips: ratio("hips"),
        innerLip: visible(approachSurfaces.innerLip), top: visible(approachSurfaces.top), slope: visible(approachSurfaces.slope),
        drySlope: visible(approachSurfaces.drySlope), floor: visible(nearFloor(pos))};
      for (const key of Object.keys(minimum) as (keyof typeof minimum)[]) minimum[key] = Math.min(minimum[key],sample[key]);
      const aim = scene.camera.getWorldDirection(new Vector3());
      expect(Math.atan2(aim.x,-aim.z)).toBeCloseTo(heading * Math.PI / 180, 5);
    };
    for (const destination of [-123,-98,-95,-123]) {
      while (heading !== destination) {
        const step = Math.sign(destination-heading);
        scene.turn(step * Math.PI / 180);
        heading += step;
        measure();
      }
      for (let i = 0; i < 70; i++) measure();
    }
    expect(peakEye).toBeLessThan(.15);
    expect(peakShoePixels).toBeLessThan(canvas.clientWidth * .12);
    expect(minimum.left).toBe(1);
    expect(minimum.right).toBe(1);
    expect(minimum.head).toBeGreaterThan(.8);
    expect(minimum.hips).toBeGreaterThan(.8);
    expect(Math.min(minimum.innerLip,minimum.top,minimum.slope)).toBeGreaterThanOrEqual(screen === "landscape" ? 5 : 7);
    expect(minimum.floor).toBeGreaterThanOrEqual(2);
    expect(minimum.drySlope).toBeGreaterThan(0);

    // Press against the solid side of the ramp, then cross the actual inward
    // slope and return over the dry approach using the same touch stick.
    scene.turn((-90 - heading) * Math.PI / 180);
    scene.stick(-1);
    const first = scene.frame().characters.adult.pos;
    expect(first.x).toBeLessThan(pos.x);
    expect(first.z).toBeCloseTo(pos.z, 5);
    for (let i = 0; i < 24; i++) pos = scene.frame().characters.adult.pos;
    expect(pos.x).toBeCloseTo(plunge.left + CHARACTER_RADIUS.adult, 2);
    expect(scene.frame().characters.adult.pos.x).toBeCloseTo(pos.x, 6);
    scene.stick(0);
    scene.stick(1);
    for (let i = 0; i < 20 && pos.x < ramp.x - .02; i++) pos = scene.frame().characters.adult.pos;
    scene.stick(0);
    scene.turn(Math.PI / 2);
    const entryX = pos.x;
    expect(Math.abs(entryX - ramp.x)).toBeLessThan(.05);
    scene.stick(-1);
    let view = scene.frame(), sawGrade = false;
    for (let i = 0; i < 120 && view.waterDepth < .47; i++) {
      sawGrade ||= view.grade > 0 && view.waterDepth > .02;
      view = scene.frame();
    }
    expect(sawGrade).toBe(true);
    expect(view.waterDepth).toBeGreaterThanOrEqual(.47);
    scene.stick(0);
    scene.stick(1);
    for (let i = 0; i < 180 && view.characters.adult.pos.z < 4.99; i++) view = scene.frame();
    scene.stick(0);
    expect(view.characters.adult.pos.z).toBeGreaterThanOrEqual(4.99);
    expect(view.characters.adult.pos.x).toBeCloseTo(entryX, 5);
    expect(view.waterDepth).toBe(0);
  };
  it.each(["portrait", "largePortrait"] as const)("keeps the shoes and entry slope throughout a %s turn at the cold rim", coldRimTurn, 90000);
  it.each(["landscape"] as const)("keeps the shoes and entry slope throughout a %s turn at the cold rim", coldRimTurn, 60000);

  it.each([
    ["desktop",false], ["desktop",true], ["portrait",false], ["portrait",true],
  ] as const)("follows the adult through the changing doorway and back (%s, clothed %s)", async (screen, clothed) => {
    const scene = await atBath("adult", {x: LEVEL.waypoints.changingIn.x, z: .60}, screen, clothed);
    scene.key("KeyE");
    expect(scene.frame().wipe).toBeGreaterThan(0);
    for (let i = 0; i < 90; i++) scene.frame();
    scene.turn(Math.PI);
    let pos = scene.frame().characters.adult.pos;
    const skin = scene.root.getObjectByName(clothed ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
    let lastEye = scene.camera.position.clone(), lastHead = projectedJoint(scene,"head");
    let peakEye = 0, peakHead = 0, minHips = 1, minLeft = 1, minRight = 1, minFloor = 8;
    const {clientWidth,clientHeight} = scene.scene.renderer.domElement;
    const advance = () => {
      pos = scene.frame().characters.adult.pos;
      expectClearTravel(scene, lastEye);
      const eye = scene.camera.position.clone(), head = projectedJoint(scene,"head");
      const move = eye.distanceTo(lastEye);
      const pixels = Math.hypot((head.x-lastHead.x)*clientWidth/2,(head.y-lastHead.y)*clientHeight/2);
      const m = meshCoverage(skin, scene.camera, ["head","hips","foot_l","foot_r"]);
      const floor = scene.frameGeometry().visibleTiles(nearFloor(pos));
      minHips = Math.min(minHips,m.hips!.inside/m.hips!.total);
      minLeft = Math.min(minLeft,m.foot_l!.inside/m.foot_l!.total);
      minRight = Math.min(minRight,m.foot_r!.inside/m.foot_r!.total);
      peakEye = Math.max(peakEye,move); peakHead = Math.max(peakHead,pixels);
      minFloor = Math.min(minFloor,floor);
      lastEye = eye; lastHead = head;
    };
    const walk = (code: string, steps: number) => {
      scene.input(code,"keydown");
      for (let i = 0; i < steps; i++) advance();
      scene.input(code,"keyup");
    };
    const rest = () => {
      const stoppedEye = scene.camera.position.clone();
      for (let i = 0; i < 60; i++) advance();
      expect(scene.camera.position.distanceTo(stoppedEye)).toBeLessThan(.002);
      const {blockers} = scene.frameGeometry();
      for (const foot of ["foot_l", "foot_r"] as const) {
        expect(visibleShoe(skin, scene.camera, blockers, foot), foot + " surface at rest").toBe(true);
      }
    };
    walk("KeyA",15);
    expect(pos.z).toBeCloseTo(-.025, 5);
    rest();
    const atThreshold = meshCoverage(skin, scene.camera, ["hips","foot_l","foot_r"]);
    for (const name of ["hips","foot_l","foot_r"]) expect(atThreshold[name]!.inside).toBe(atThreshold[name]!.total);
    walk("KeyD",1);
    expect(pos.z).toBeCloseTo(.0166667, 5);
    walk("KeyA",17);
    expect(pos.z).toBeCloseTo(-.6916667, 5);
    rest();
    walk("KeyA",12);
    expect(pos.z).toBeLessThan(LEVEL.waypoints.changingIn.z);
    walk("KeyD",43);
    expect(pos.x).toBeCloseTo(LEVEL.waypoints.changingIn.x,5);
    expect(pos.z).toBeCloseTo(.6,5);
    rest();
    expect(peakEye).toBeLessThan(.10);
    expect(peakHead).toBeLessThan(clientHeight * .08);
    expect(Math.min(minHips,minLeft,minRight)).toBeGreaterThan(.8);
    expect(minFloor).toBeGreaterThanOrEqual(2);
  }, 30000);

  it.each([
    ["wet entrance", "desktop", false], ["wet entrance", "desktop", true],
    ["wet entrance", "portrait", false], ["wet entrance", "portrait", true],
    ["west jamb", "desktop", true], ["east jamb", "portrait", false],
  ] as const)("keeps the passage rule at the %s on %s (clothed %s)", async (place, screen, clothed) => {
    const opening = LEVEL.doors.find(door => door.id === "bath_changing")!.box;
    const x = place === "wet entrance" ? LEVEL.waypoints.changingIn.x :
      place === "west jamb" ? opening.minX - .10 : opening.maxX + .10;
    const scene = await atBath("adult", {x, z: .60}, screen, clothed);
    if (place !== "wet entrance") {
      scene.key("KeyE");
      expect(scene.frame().wipe).toBeGreaterThan(0);
      for (let i = 0; i < 90; i++) scene.frame();
    }
    scene.turn(Math.PI);
    scene.input("KeyA", "keydown");
    let pos = scene.frame().characters.adult.pos;
    for (let i = 0; i < 35; i++) pos = scene.frame().characters.adult.pos;
    scene.input("KeyA", "keyup");
    const overlay = scene.elements.get("hud")!.find("hud-overlay") as unknown as HTMLElement;
    if (place === "wet entrance") {
      expect(overlay.innerHTML).toContain("F2");
      expect(pos.z).toBeLessThan(0);
    } else {
      expect(overlay.innerHTML).not.toContain("F2");
      expect(pos.x).toBeCloseTo(x, 5);
      expect(pos.z).toBeCloseTo(opening.maxZ + CHARACTER_RADIUS.adult, 2);
      scene.inspect("standing beside the door jamb");
    }
  });

  it("keeps a one-pixel orbit continuous in both directions beside the bather", async () => {
    const scene = await atBath("child", besideBather);
    scene.turn(Math.PI/2 + 114.2865 * Math.PI/180);
    for (let i = 0; i < 60; i++) scene.frame();
    scene.worldScene.updateMatrixWorld(true);
    let eye = scene.camera.position.clone(), foot = projectedJoint(scene, "foot_l");
    let maxEye = 0, maxPixels = 0;
    const {clientWidth, clientHeight} = scene.scene.renderer.domElement;
    for (const [dx, frames] of [[1,1], [-1,1], [1,1], [-1,1], [1,24], [-1,48], [1,24]] as const) {
      for (let i = 0; i < frames; i++) {
        scene.drag(dx, 0);
        scene.frame();
        expectClearTravel(scene, eye);
        const nextEye = scene.camera.position.clone(), nextFoot = projectedJoint(scene, "foot_l");
        maxEye = Math.max(maxEye, nextEye.distanceTo(eye));
        maxPixels = Math.max(maxPixels, Math.hypot((nextFoot.x - foot.x) * clientWidth / 2, (nextFoot.y - foot.y) * clientHeight / 2));
        eye = nextEye;
        foot = nextFoot;
      }
    }
    expect.soft(maxEye).toBeLessThan(.08);
    expect.soft(maxPixels).toBeLessThan(12);
    scene.inspect("standing beside bather");
  });

  it.each(["portrait", "landscape"] as const)("keeps the clothed adult in the %s frame on the cold bath rim", async screen => {
    const scene = await atBath("adult", { x: ramp.x, z: 5.01 }, screen, true);
    scene.turn(Math.PI/2);
    scene.stick(-1);
    let pos = scene.frame().characters.adult.pos;
    for (let i = 0; i < 120 && pos.z > 4.05; i++) pos = scene.frame().characters.adult.pos;
    scene.stick(0);
    expect(pos.x).toBeCloseTo(ramp.x, 2);
    expect(pos.z).toBeCloseTo(4.0469, 2);
    scene.turn(-123 * Math.PI/180);
    for (let i = 0; i < 60; i++) scene.frame();
    const rim = scene.inspect("cold bath rim at rest");
    const skin = scene.root.getObjectByName("outfit_clothed") as SkinnedMesh;
    const coverage = meshCoverage(skin, scene.camera, ["head", "hips", "shin_r", "foot_l", "foot_r"]);
    expect(Math.atan2(rim.aim.x, -rim.aim.z)).toBeCloseTo(-123 * Math.PI/180, 5);
    for (const [name, count] of Object.entries(coverage)) {
      expect(count.total, name).toBeGreaterThan(0);
      expect.soft(count.inside, name).toBe(count.total);
    }
    const mapButton = scene.elements.get("map")!.find("minimap-button")!;
    const offset = scene.camera.filmOffset;
    scene.key("KeyC");
    scene.frame();
    expect(mapButton.attributes.get("aria-expanded")).toBe("true");
    scene.key("KeyC");
    scene.frame();
    expect(mapButton.attributes.get("aria-expanded")).toBe("false");
    scene.frame();
    expect(scene.camera.filmOffset).toBeCloseTo(offset, 6);
    scene.turn(123 * Math.PI/180);
    scene.stick(1);
    for (let i = 0; i < 120 && pos.z < 4.99; i++) pos = scene.frame().characters.adult.pos;
    scene.stick(0);
    expect(pos.z).toBeGreaterThanOrEqual(4.99);
    expect(pos.x).toBeCloseTo(ramp.x, 2);
  });

  it.each(["desktop", "portrait"] as const)("keeps the child and footing through a dry wall stop on %s", async screen => {
    const scene = await atBath("child", { x: 9.65, z: 7.26 }, screen, screen === "portrait");
    scene.turn(Math.PI/2);
    scene.frame();
    const lastEye = scene.camera.position.clone();
    scene.input("KeyS", "keydown");
    let maxBody = 0;
    const trackBody = () => {
      const view = scene.frame();
      expectClearTravel(scene, lastEye);
      lastEye.copy(scene.camera.position);
      for (const joint of ["head", "hips", "foot_l", "foot_r"]) {
        const p = projectedJoint(scene, joint);
        maxBody = Math.max(maxBody, Math.abs(p.x), Math.abs(p.y), Math.abs(p.z));
      }
      return view.characters.child.pos.z;
    };
    let sawRim = false, stopped = false;
    for (let i = 0; i < 350; i++) {
      const z = trackBody();
      if (!sawRim && z > 8.71) {
        scene.inspect("bath rim on retreat");
        sawRim = true;
      }
      if (z >= 10.649) { stopped = true; break; }
    }
    expect(sawRim && stopped).toBe(true);
    for (let i = 0; i < 30; i++) trackBody();
    scene.input("KeyS", "keyup");
    for (let i = 0; i < 60; i++) trackBody();
    const rest = scene.inspect("against the dry wall after release");
    expect(rest.pos.z).toBeCloseTo(10.65, 2);
    expect(rest.ringSamples).toBeGreaterThanOrEqual(2);
    const skin = scene.root.getObjectByName(screen === "portrait" ? "outfit_clothed" : "outfit_bath") as SkinnedMesh;
    const coverage = meshCoverage(skin, scene.camera, ["head", "foot_l", "foot_r"]);
    for (const [name, count] of Object.entries(coverage)) {
      expect(count.total, name).toBeGreaterThan(0);
      expect.soft(count.inside, name).toBe(count.total);
    }
    scene.input("KeyW", "keydown");
    let z = rest.pos.z;
    for (let i = 0; i < 180 && z > 8.70; i++) z = trackBody();
    scene.input("KeyW", "keyup");
    expect(z).toBeLessThanOrEqual(8.70);
    expect.soft(maxBody).toBeLessThan(1);
  });

  it("keeps the accompanied child and the tiles visible near the standing bather through drag, movement and recenter", async () => {
    const scene = await atBath("child", besideBather);
    scene.drag((acrossBath + Math.PI/2) / ORBIT_DRAG_RATE, 0);
    const level = scene.inspect("level");
    scene.drag(0, 110);
    const down = scene.inspect("drag down");
    scene.drag(0, -240);
    const up = scene.inspect("drag up");
    expect(down.aim.y).toBeLessThan(level.aim.y);
    expect(up.aim.y).toBeGreaterThan(level.aim.y);
    expect(Math.atan2(up.aim.x,-up.aim.z)).toBeCloseTo(acrossBath, 4);
    let previous = up;
    for (const [key, direction, sign] of [["KeyS", forwardOf(acrossBath), -1], ["KeyW", forwardOf(acrossBath), 1],
      ["KeyD", rightOf(acrossBath), 1]] as const) {
      scene.input(key, "keydown");
      for (let i = 0; i < 6; i++) scene.frame();
      scene.input(key, "keyup");
      const current = scene.inspect(key);
      const dx = current.pos.x - previous.pos.x, dz = current.pos.z - previous.pos.z;
      expect(dx * direction.x + dz * direction.z, key).toBeCloseTo(sign * Math.hypot(dx,dz), 4);
      expect(Math.hypot(dx,dz), key).toBeGreaterThan(.01);
      previous = current;
    }
    scene.key("Space");
    const centered = scene.inspect("recenter");
    const facing = rightOf(acrossBath);
    const heading = Math.hypot(centered.aim.x, centered.aim.z);
    expect((centered.aim.x * facing.x + centered.aim.z * facing.z) / heading).toBeCloseTo(1, 6);
    scene.input("KeyS", "keydown");
    for (let i = 0; i < 6; i++) scene.frame();
    scene.input("KeyS", "keyup");
    const reverse = scene.inspect("reverse");
    expect((reverse.pos.x-centered.pos.x)*facing.x + (reverse.pos.z-centered.pos.z)*facing.z).toBeLessThan(-.01);
  });

  it("keeps the child in frame while crossing the shoulder obstruction in both directions", async () => {
    const entry = await atBath("child", { x: visitor.pos.x + .71, z: visitor.pos.z - .69 });
    entry.drag((acrossBath + Math.PI/2) / ORBIT_DRAG_RATE, 100);
    const start = entry.inspect("before crossing").pos;
    let previous = entry.root.getObjectByName("foot_l")!.getWorldPosition(new Vector3()).project(entry.camera);
    let largestStep = 0;
    for (const [keys, label] of [[["KeyW","KeyD"],"forward"],[["KeyS","KeyA"],"back"]] as const) {
      for (const key of keys) entry.input(key,"keydown");
      for (let i = 0; i < 84; i++) {
        entry.frame();
        for (const joint of ["head","hips","foot_l","foot_r"]) {
          const p = entry.root.getObjectByName(joint)!.getWorldPosition(new Vector3()).project(entry.camera);
          expect(Math.max(Math.abs(p.x),Math.abs(p.y)), label + " " + joint).toBeLessThan(.97);
          expect(Math.abs(p.z)).toBeLessThan(1);
          if (joint === "foot_l") {
            largestStep = Math.max(largestStep,Math.abs(p.x-previous.x),Math.abs(p.y-previous.y));
            previous = p;
          }
        }
      }
      for (const key of keys) entry.input(key,"keyup");
      const end = entry.inspect(label).pos;
      if (label === "forward") expect(end.z - start.z).toBeGreaterThan(.7);
      else expect(Math.hypot(end.x-start.x,end.z-start.z)).toBeLessThan(.04);
    }
    expect(largestStep).toBeLessThan(.25);
  });

  it("follows the child's feet from dry tile down the main bath slope and back", async () => {
    const bank = LEVEL.zones.find(zone => zone.id === "bathwater")!.box.minZ;
    const entry = await atBath("child", { x: besideBather.x, z: bank - .12 });
    entry.drag(1.5 * Math.PI / ORBIT_DRAG_RATE, -70);
    expect(entry.inspect("dry before entry").depth).toBe(0);
    entry.input("KeyW","keydown");
    let sawSlope = false;
    for (let i = 0; i < 90; i++) {
      const view = entry.frame();
      if (!sawSlope && view.waterDepth > .02 && view.grade > 0) {
        entry.inspect("wet slope");
        sawSlope = true;
      }
      if (view.waterDepth > .25) break;
    }
    entry.input("KeyW","keyup");
    expect(sawSlope).toBe(true);
    expect(entry.inspect("submerged tile").depth).toBeGreaterThan(.25);
    entry.input("KeyS","keydown");
    for (let i = 0; i < 90; i++) {
      if (entry.frame().waterDepth === 0) break;
    }
    entry.input("KeyS","keyup");
    const exit = entry.inspect("dry after exit");
    expect(exit.depth).toBe(0);
    expect(exit.pos.z).toBeLessThanOrEqual(bank);
  });

  it.each([
    ["adult", besideBather, "desktop", acrossBath], ["child", ramp, "desktop", acrossBath],
    ["child", besideBather, "portrait", acrossBath], ["adult", ramp, "portrait", acrossBath],
    ["child", besideBather, "desktop", Math.PI/2], ["adult", besideBather, "desktop", Math.PI/2],
    ["child", besideBather, "portrait", Math.PI/2], ["child", besideBather, "landscape", acrossBath],
    ["adult", {x: ramp.x, z: plunge.inside - .1}, "landscape", -Math.PI/2],
    ["child", {x: besideBather.x, z: visitor.pos.z - .60}, "desktop", acrossBath],
    ["adult", {x: ramp.x, z: plunge.inside - .1}, "desktop", -Math.PI/2],
    ["child", {x: 9.6, z: LEVEL.duckWater[0]!.minZ + .12}, "desktop", Math.PI],
  ] as const)("keeps the %s and surrounding tiles visible at %j (%s, yaw %d)", async (id,pos,screen,yaw) => {
    const touch = screen !== "desktop";
    const scene = await atBath(id, pos, screen, touch);
    const rate = touch ? -TOUCH_LOOK_RATE : ORBIT_DRAG_RATE;
    scene.drag((yaw + Math.PI/2) / rate, 0);
    for (let i = 0; i < 20; i++) scene.frame();
    const level = scene.inspect("level");
    const facing = forwardOf(yaw);
    const horizontal = Math.hypot(level.aim.x, level.aim.z);
    expect((level.aim.x*facing.x + level.aim.z*facing.z)/horizontal).toBeCloseTo(1, 6);
    scene.drag(0, touch ? -140 : 140);
    const down = scene.inspect("drag down");
    scene.drag(0, touch ? 280 : -280);
    const up = scene.inspect("drag up");
    expect(down.aim.y).toBeLessThan(level.aim.y);
    expect(up.aim.y).toBeGreaterThan(level.aim.y);
  });

  it("retains the free shoulder camera and vertical look on the dry bath aisle", async () => {
    const scene = await atBath("child", LEVEL.waypoints.bathMid);
    const yaw = Math.PI/2, pitch = .35;
    scene.drag((yaw + Math.PI/2) / ORBIT_DRAG_RATE, -pitch / ORBIT_DRAG_RATE);
    const view = scene.frame(), focus = view.characters.child.pos;
    const pose = shoulderPose("child", focus, yaw, obstaclesFor(LEVEL, {kidsGate:"open",frontExit:"closed"}), pitch);
    const expectedEye = new Vector3(pose.eye.x,pose.eye.y,pose.eye.z);
    const aim = new Vector3(pose.target.x,pose.target.y,pose.target.z).sub(expectedEye).normalize();
    expect(scene.camera.position.distanceTo(expectedEye)).toBeLessThan(1e-8);
    expect(scene.camera.getWorldDirection(new Vector3()).distanceTo(aim)).toBeLessThan(1e-8);
  });

  it("keeps the child's feet and the floor under them in frame along the lockers, in both outfits", async () => {
    const scene = await atBath("child", LEVEL.waypoints.bathMid);
    const framed = (label: string) => {
      scene.worldScene.updateMatrixWorld(true);
      const skin = ["outfit_clothed", "outfit_bath"].map(name => scene.root.getObjectByName(name))
        .find(part => part instanceof SkinnedMesh && part.visible) as SkinnedMesh;
      for (const [name, count] of Object.entries(meshCoverage(skin, scene.camera, ["head", "foot_l", "foot_r"]))) {
        if (name !== "whole outfit") expect(count.inside, `${label}: ${skin.name} ${name}`).toBe(count.total);
      }
      for (const foot of ["foot_l", "foot_r"] as const) {
        const ankle = scene.root.getObjectByName(foot)!.getWorldPosition(new Vector3());
        const floor = new Vector3(ankle.x, bathFooting(LEVEL, ankle).ground + .001, ankle.z).project(scene.camera);
        expect(Math.max(Math.abs(floor.x), Math.abs(floor.y)), `${label}: floor under ${foot}`).toBeLessThan(1);
      }
    };
    const walk = (keys: string[], frames: number, label?: string) => {
      for (const key of keys) scene.input(key, "keydown");
      for (let i = 0; i < frames; i++) {
        scene.frame();
        if (label) framed(label);
      }
      for (const key of keys) scene.input(key, "keyup");
    };
    const rest = (label: string) => {
      for (let i = 0; i < 60; i++) {
        scene.frame();
        framed(label);
      }
    };
    // Back at the escort save (east view): dry on the mat, walk north past the doorway to the lockers.
    scene.key("KeyR");
    scene.frame();
    walk(["KeyA"], 96);
    walk(["KeyW"], 24);
    scene.key("KeyE");
    for (let i = 0; i < 150; i++) scene.frame();
    walk(["KeyS", "KeyA"], 9);
    walk(["KeyA"], 102);
    walk(["KeyW", "KeyA"], 22, "into the changing room");
    walk(["KeyA"], 76, "toward the lockers");
    // The body faces north while the view still looks east, across the lockers.
    rest("bath outfit beside the lockers");
    scene.key("KeyE");
    rest("dressed beside the lockers");
    scene.key("Space");
    rest("recentred behind the child");
    walk(["KeyL"], 43, "turning back across the lockers");
    rest("sideways again");
    walk(["KeyA"], 50, "along the lockers");
    rest("north end of the lockers");
    const {blockers} = scene.frameGeometry();
    const skin = scene.root.getObjectByName("outfit_clothed") as SkinnedMesh;
    for (const foot of ["foot_l", "foot_r"] as const) expect(visibleShoe(skin, scene.camera, blockers, foot), foot).toBe(true);
  }, 30000);

  const crossings = (["desktop", "portrait"] as const).flatMap(screen => [
    ...(["west", "east"] as const).flatMap(facing =>
      [20, 45].map(frames => ({ id: "adult" as const, screen, facing, frames }))),
    { id: "child" as const, screen, facing: "west" as const, frames: 45 },
  ]);
  it.each(crossings)(
    "keeps the dressed $id framed through the reception doorway while strafing ($screen, facing $facing, $frames frames)", async ({id, screen, facing, frames}) => {
    // Facing along the partition in the doorway, a sideways step crosses from the
    // changing room into the reception and back. Facing east, the lens passes
    // the end of the west jamb on the way back (around z −5.24).
    const scene = await atBath(id, {x: 6.8, z: -4.61}, screen, true, true);
    if (facing === "east") scene.turn(Math.PI);
    for (let i = 0; i < 45; i++) scene.frame();
    const edge = LEVEL.zones.find(zone => zone.id === "changing")!.box.minZ;
    const eye = scene.camera.position.clone(), aim = scene.camera.getWorldDirection(new Vector3());
    const [out, back] = facing === "east" ? ["KeyA", "KeyD"] : ["KeyD", "KeyA"];
    for (const [key, into] of [[out, "reception"], [back, "changing room"]] as const) {
      scene.input(key, "keydown");
      let crossed = false;
      for (let i = 1; i <= frames; i++) {
        const {x, z} = scene.frame().characters[id].pos;
        const label = `${key} frame ${i} at z ${z.toFixed(3)}`;
        crossed ||= into === "reception" ? z < edge : z > edge;
        // At the doorway the lens follows the moving body without a cut.
        const doorway = Math.abs(z - edge) < .1;
        expect(eye.distanceTo(scene.camera.position), label).toBeLessThan(doorway ? .1 : .4);
        expect(aim.angleTo(scene.camera.getWorldDirection(new Vector3())) * 180 / Math.PI, label).toBeLessThan(doorway ? 3 : 10);
        expectClearTravel(scene, eye);
        const {visibleTiles} = scene.frameGeometry();
        const step = into === "reception" ? -1 : 1;
        const ahead = [.32, .60, .90].flatMap(d => [-.18, 0, .18].map(side => ({x: x + side, z: z + step * d})));
        // Check the line to the tile itself as well as the sample just above it.
        expect(visibleTiles(ahead, true), label + " next floor beyond the shoes").toBeGreaterThan(0);
        const skin = scene.root.getObjectByName("outfit_clothed") as SkinnedMesh;
        for (const [name, count] of Object.entries(meshCoverage(skin, scene.camera, ["foot_l", "foot_r"]))) {
          if (name !== "whole outfit") expect(count.inside, `${label}: ${name}`).toBe(count.total);
        }
        for (const foot of ["foot_l", "foot_r"] as const) {
          const ankle = scene.root.getObjectByName(foot)!.getWorldPosition(new Vector3());
          const floor = new Vector3(ankle.x, bathFooting(LEVEL, ankle).ground + .001, ankle.z).project(scene.camera);
          expect(Math.max(Math.abs(floor.x), Math.abs(floor.y)), `${label}: floor under ${foot}`).toBeLessThan(1);
        }
        eye.copy(scene.camera.position);
        aim.copy(scene.camera.getWorldDirection(new Vector3()));
      }
      scene.input(key, "keyup");
      expect(crossed, `${key} reaches the ${into}`).toBe(true);
    }
  }, 60000);

  it.each(["desktop", "portrait"] as const)("clears the rail on a long north-facing reception crossing (%s)", async screen => {
    const scene = await atBath("adult", {x: 6.8, z: -4.61}, screen, true);
    scene.turn(Math.PI / 2);
    for (let i = 0; i < 45; i++) scene.frame();
    const previous = scene.camera.position.clone();
    for (const key of ["KeyW", "KeyS"]) {
      scene.input(key, "keydown");
      for (let i = 0; i < 45; i++) {
        scene.frame();
        expectClearTravel(scene, previous);
        scene.frameGeometry(); // Cast through all four corners of the near plane as well.
        previous.copy(scene.camera.position);
      }
      scene.input(key, "keyup");
    }
  }, 30000);
});
