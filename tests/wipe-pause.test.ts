import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { DT, SAUNA_LIMIT, WIPE_TICKS } from "../src/core/tuning";
import { LEVEL } from "../src/level/layout";
import { startRigEntry } from "./helpers/rigEntry";
import { attachCotton, chestContact, cottonGrip, cottonVertices, headVertices, loadRigAsset } from "./helpers/rigAssets";
import { separatingGap } from "./helpers/separatingPlane";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function readPose(root: THREE.Object3D, towel: THREE.Object3D) {
  root.updateWorldMatrix(true,false);
  root.updateMatrixWorld(true);
  towel.updateWorldMatrix(true,true);
  const cloth = cottonVertices(towel);
  const palm = root.getObjectByName("socket_hand_r")!.getWorldPosition(new THREE.Vector3());
  const crown = root.getObjectByName("head")!.worldToLocal(towel.getWorldPosition(new THREE.Vector3()));
  return { cloth, palm, crown };
}
const clothDistance = (a: THREE.Vector3[], b: THREE.Vector3[]) =>
  Math.max(...a.map((p,i) => p.distanceTo(b[i]!)));

for (const id of ["child","adult"] as const) for (const clothing of ["clothed","unclothed"] as const) {
  const startWipe = () => startRigEntry(id,s => {
    Object.assign(s.player,{clothing,wet:"wet",towel:"head",zone:"bath",pos:{...LEVEL.waypoints.bathDoorDry}});
  });
  it.each(["map","settings"] as const)(`resumes the ${id} ${clothing} E wipe from %s on the next active frame`, async modal => {
    const {scene:actual,root,towel,draws,key,elements,frame,elapse} = await startWipe();
    const {GameScene} = await import("../src/view/scene");
    const control = new GameScene(document.createElement("div"),LEVEL);
    const referenceRoot = await loadRigAsset(id);
    control.setCharacterModel(id,referenceRoot);
    const referenceTowel = await attachCotton(control,id);
    const observed = { root,towel,pose: () => readPose(root,towel) };
    const reference = { pose: () => readPose(referenceRoot,referenceTowel) };
    const skin = observed.root.getObjectByName(clothing === "clothed" ? "outfit_clothed" : "outfit_bath") as THREE.SkinnedMesh;
    const measureChest = chestContact(observed.root,skin);
    const posedHead = headVertices(skin);
    const gripDistance = cottonGrip(observed.towel);
    const reset = vi.spyOn(actual,"resetPresentation");
    let active = 0;
    const play = () => {
      const n = draws.mock.calls.length;
      frame();
      expect(draws.mock.calls.length).toBe(n+1);
      const [view,,facing] = draws.mock.lastCall!;
      control.positionCharacters(view,active++/60,facing);
      return view;
    };
    play(); play();
    expect(skin.visible).toBe(true);
    const home = observed.pose().crown;
    const crownGap = () => {
      const cloth = observed.pose().cloth;
      return Math.min(...cloth.map(p=>p.y)) - Math.max(...posedHead().map(p=>p.y));
    };
    expect(Math.abs(crownGap())).toBeLessThan(.004);
    const pause = (drawWhilePaused: boolean) => {
      const n = draws.mock.calls.length;
      const dialog = elements.get(modal === "map" ? "map" : "hud")!
        .find(modal === "map" ? "minimap-dialog" : "hud-settings-dialog")!;
      key(modal === "map" ? "KeyC" : "Escape");
      frame();
      expect(dialog.open).toBe(true);
      // A quiet tab may receive no animation callback before the close event.
      if (drawWhilePaused) frame(2000);
      else elapse(2000);
      if (modal === "map") { key("KeyC"); frame(); }
      else elements.get("hud")!.find("hud-settings-close")!.dispatchEvent(new Event("click"));
      expect(dialog.open).toBe(false);
      expect(draws.mock.calls.length).toBe(n);
    };
    const pauses = [11,79,140]; // 0.17, 1.30 and 2.32 s after pressing E.
    let previous: { a: ReturnType<typeof readPose>; b: ReturnType<typeof readPose> } | undefined;
    key("KeyE");
    for (let tick=1; tick<=WIPE_TICKS+18; tick++) {
      const view = play();
      expect(view.wipe).toBeCloseTo(tick<=WIPE_TICKS ? tick/WIPE_TICKS : 0,9);
      const at = pauses.find(start => tick>=start && tick<=start+2);
      if (at === undefined) continue;
      const a=observed.pose(), b=reference.pose();
      expect(a.cloth.length).toBeGreaterThan(8);
      expect(clothDistance(a.cloth,b.cloth),`cotton at tick ${tick}`).toBeLessThan(.000001);
      expect(a.palm.distanceTo(b.palm),`palm at tick ${tick}`).toBeLessThan(.000001);
      expect(a.crown.distanceTo(b.crown),`cloth relative to head at tick ${tick}`).toBeLessThan(.000001);

      const head = posedHead();
      const normal = new THREE.Vector3(0,1,0).applyQuaternion(observed.towel.getWorldQuaternion(new THREE.Quaternion()));
      const center = observed.towel.getWorldPosition(new THREE.Vector3()).sub(new THREE.Box3().setFromPoints(head).getCenter(new THREE.Vector3()));
      expect(separatingGap(head,a.cloth,[normal,new THREE.Vector3(0,1,0),new THREE.Vector3(0,-1,0),center])).toBeGreaterThan(-.00002);
      if (a.crown.distanceTo(home)>.01) expect(gripDistance(a.palm,a.cloth)).toBeLessThan(.013);
      if (at===79) {
        const gaps = measureChest(a.cloth);
        expect(gaps.length).toBeGreaterThan(3);
        expect(Math.abs(Math.min(...gaps))).toBeLessThan(.018);
      }
      if (tick === at) {
        pause(at !== 79);
        const held=observed.pose();
        expect(clothDistance(held.cloth,a.cloth)).toBe(0);
        expect(held.palm.distanceTo(a.palm)).toBe(0);
      } else {
        const expectedTravel = clothDistance(b.cloth,previous!.b.cloth);
        expect(expectedTravel).toBeGreaterThan(.001);
        expect(clothDistance(a.cloth,previous!.a.cloth)).toBeCloseTo(expectedTravel,6);
        expect(a.palm.distanceTo(previous!.a.palm)).toBeCloseTo(b.palm.distanceTo(previous!.b.palm),6);
      }
      previous={a,b};
    }
    expect(observed.pose().crown.distanceTo(home)).toBeLessThan(.0001);
    expect(Math.abs(crownGap())).toBeLessThan(.004);
    expect(reset).not.toHaveBeenCalled();
    key("KeyR");
    expect(play().wipe).toBe(0);
    expect(reset).toHaveBeenCalledOnce();
    key("KeyE");
    for (let i=0;i<20;i++) expect(play().wipe).toBeGreaterThan(0);
    key("KeyR");
    expect(play().wipe).toBe(0);
    expect(reset).toHaveBeenCalledTimes(2);
    expect(observed.pose().crown.distanceTo(home)).toBeLessThan(.0001);
  });

  it.each([[249,0],[251,0],[300,0],[300,8]] as const)(
    `keeps the ${id} ${clothing} E wipe on its five ticks after %i ms with %i ms in the accumulator`, async (delay,fraction) => {
    // Include a late frame taking the first E and one spanning the start of stow.
    const starts = [0,11,79,120,140];
    const capture = async (delayedAt?: number) => {
      const {root,towel,frame,key} = await startWipe();
      const skin = root.getObjectByName(clothing === "clothed" ? "outfit_clothed" : "outfit_bath") as THREE.SkinnedMesh;
      const getHead = headVertices(skin), grip = cottonGrip(towel), chest = chestContact(root,skin);
      frame(); frame();
      if (fraction) frame(fraction);
      const home = readPose(root,towel).crown;
      const measure = (tick: number) => {
        const pose = readPose(root,towel), head = getHead();
        const normal = new THREE.Vector3(0,1,0).applyQuaternion(towel.getWorldQuaternion(new THREE.Quaternion()));
        const center = towel.getWorldPosition(new THREE.Vector3()).sub(new THREE.Box3().setFromPoints(head).getCenter(new THREE.Vector3()));
        let chestGap: number | undefined;
        if (tick >= 79 && tick <= 85) {
          const gaps = chest(pose.cloth);
          expect(gaps.length).toBeGreaterThan(3);
          chestGap = Math.min(...gaps);
        }
        return { ...pose, grip: pose.crown.distanceTo(home)>.01 ? grip(pose.palm,pose.cloth) : 0,
          head: separatingGap(head,pose.cloth,[normal,new THREE.Vector3(0,1,0),new THREE.Vector3(0,-1,0),center]),
          chestGap };
      };
      const poses = new Map([[0,measure(0)]]);
      key("KeyE");
      for (let tick=0;tick<(delayedAt ?? 140)+6;) {
        const slow = tick === delayedAt;
        const view = frame(slow ? delay : 1000/60);
        tick += slow ? 5 : 1;
        expect(view.wipe).toBeCloseTo(tick/WIPE_TICKS,9);
        if (starts.some(t=>tick===t || tick===t+5 || tick===t+6)) poses.set(tick,measure(tick));
      }
      return poses;
    };
    const ordinary = await capture();
    for (const start of starts) {
      const late = await capture(start);
      for (const tick of [start,start+5,start+6]) {
        const a = late.get(tick)!, b = ordinary.get(tick)!;
        expect(clothDistance(a.cloth,b.cloth),`cloth at tick ${tick}`).toBeLessThan(.000001);
        expect(a.palm.distanceTo(b.palm),`hand at tick ${tick}`).toBeLessThan(.000001);
        expect(a.crown.distanceTo(b.crown)).toBeLessThan(.000001);
        expect(a.grip).toBeLessThan(.013);
        expect(a.head).toBeGreaterThan(-.00002);
        if (a.chestGap !== undefined) expect(Math.abs(a.chestGap)).toBeLessThan(.018);
        if (tick > start) {
          const previous = tick === start+5 ? start : start+5;
          const from = late.get(previous)!, reference = ordinary.get(previous)!;
          const travel = clothDistance(reference.cloth,b.cloth);
          expect(travel).toBeGreaterThan(.001);
          expect(clothDistance(from.cloth,a.cloth)).toBeCloseTo(travel,6);
          expect(from.palm.distanceTo(a.palm)).toBeCloseTo(reference.palm.distanceTo(b.palm),6);
        }
      }
    }
  });
}

it.each(["child","adult"] as const)("charges the %s's real sauna time while the E wipe advances five ticks",async id=>{
  const {root,towel,frame,key,input,scene}=await startRigEntry(id,s=>{
    Object.assign(s.player,{towel:"head",wet:"wet",clothing:"unclothed",zone:"bath",pos:{...LEVEL.waypoints.saunaDoorDry}});
    s.guardian={at:8,pos:{...LEVEL.guardianPath[8]!},escortRequested:true};
  });
  const hud=vi.spyOn((await import("../src/view/hud")).Hud.prototype,"update");
  const current=()=>hud.mock.lastCall![0];
  const reset=vi.spyOn(scene,"resetPresentation");
  frame(); frame();
  const home=readPose(root,towel).crown;
  key("KeyE"); expect(frame().wipe).toBeCloseTo(1/WIPE_TICKS,9);
  input("KeyS","keydown");
  for(let i=0;i<65 && current().player.zone==="bath";i++) frame();
  input("KeyS","keyup");
  const before=current();
  expect(before.player.zone).toBe("sauna_entry");
  expect(before.wipeTicks).toBeGreaterThan(10);
  frame(300);
  const after=current();
  expect(after.tickCount-before.tickCount).toBe(5);
  expect(before.wipeTicks-after.wipeTicks).toBe(5);
  expect(after.sauna.elapsed-before.sauna.elapsed).toBeCloseTo(.300,9);
  frame();
  expect(current().sauna.elapsed-after.sauna.elapsed).toBeCloseTo(DT,9);
  const due=frame(1000*SAUNA_LIMIT[id]);
  expect(due.wipe).toBe(0);
  expect(current().player).toMatchObject({pos:LEVEL.waypoints.saunaDoorDry,wet:"wet",zone:"bath"});
  expect(current().sauna.elapsed).toBe(0);
  expect(reset).toHaveBeenCalledOnce();
  expect(readPose(root,towel).crown.distanceTo(home)).toBeLessThan(.0001);
});
