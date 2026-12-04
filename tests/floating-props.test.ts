import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { DT, REACH } from "../src/core/tuning";
import type { Vec2 } from "../src/core/types";
import { FLOATING_PROP_SITES } from "../src/level/floatingProps";
import { CHARACTER_RADIUS, LEVEL } from "../src/level/layout";
import { circleOverlapsBox, distance } from "../src/sim/geometry";
import { wallsFor } from "../src/sim/movement";
import { shoreOf } from "../src/sim/waterRegion";
import { zoneAt } from "../src/sim/zones";
import { FollowCamera } from "../src/view/camera";
import { deriveView } from "../src/view/deriveView";
import { createFloatingProps } from "../src/view/floatingProps";
import { obstaclesFor } from "../src/view/shoulder";
import { duckFindsFirstMilk } from "./helpers/route";
import { Sim } from "./helpers/sim";

const [top, boat] = FLOATING_PROP_SITES;
const offset = (p: Vec2, x: number, z = 0): Vec2 => ({ x: p.x + x, z: p.z + z });
const rotation = (pivot: THREE.Object3D) => [pivot.rotation.x, pivot.rotation.y, pivot.rotation.z] as const;

describe("floating bath toys", () => {
  it("keeps both silhouettes in open water away from fixtures and milk interactions", () => {
    const toys = createFloatingProps();
    const banks = shoreOf(LEVEL.duckWater);
    const walls = wallsFor(LEVEL, { kidsGate: "closed", frontExit: "closed" });
    for (const site of FLOATING_PROP_SITES) {
      expect(zoneAt(LEVEL, site)).toBe(site === top ? "bathwater" : "kids_pool");
      const pivot = toys.root.getObjectByName(site.kind)!;
      const bounds = new THREE.Box3().setFromObject(pivot, true);
      expect(bounds.min.y).toBeLessThan(site.surfaceY);
      expect(bounds.max.y - site.surfaceY).toBeGreaterThan(0.15);
      const reach = Math.max(site.x - bounds.min.x, bounds.max.x - site.x, site.z - bounds.min.z, bounds.max.z - site.z);
      expect(reach).toBeLessThan(0.2);
      expect([...banks, ...walls].some(b => circleOverlapsBox(site, reach + CHARACTER_RADIUS.duck, b))).toBe(false);
      for (const bottle of Object.values(LEVEL.nodes)) expect(distance(site, bottle)).toBeGreaterThan(REACH.milk + reach);
    }
  });

  it.each([{ trip: "direct route", detour: false }, { trip: "route via both toys", detour: true }])(
    "reaches both milk bottles on the $trip with normal simulation movement", ({ detour }) => {
      const sim = new Sim();
      const toys = createFloatingProps();
      const reacted = new Set<string>();
      const step = sim.step.bind(sim);
      vi.spyOn(sim, "step").mockImplementation(input => {
        const events = step(input);
        const view = deriveView(sim.state, LEVEL);
        const swimmer = view.active === "duck" && view.waterDepth > 0 ? view.characters.duck.pos : null;
        toys.update(swimmer, DT);
        for (const pivot of toys.root.children) {
          if (rotation(pivot).some(angle => Math.abs(angle) > 0.05)) reacted.add(pivot.name);
        }
        return events;
      });
      if (detour) sim.walk([top]);
      duckFindsFirstMilk(sim);
      sim.walk([LEVEL.waypoints.poolIn]);
      if (detour) sim.walk([boat]);
      sim.walk([LEVEL.waypoints.milk1Swim]);
      sim.press("interact");
      expect(sim.stage).toBe("child");
      expect(sim.state.milk.milk2).toBe("collected");
      expect([...reacted]).toEqual(detour ? [top.kind, boat.kind] : []);
    },
  );

  it.each(FLOATING_PROP_SITES)("$kind reacts only to a nearby crossing and settles at its fixed anchor", site => {
    const toys = createFloatingProps();
    const pivot = toys.root.getObjectByName(site.kind)!;
    const other = toys.root.children.find(child => child !== pivot)!;
    const anchor = pivot.position.clone();
    for (let i = 0; i < 90; i++) {
      toys.update(site, DT);
      expect(rotation(pivot)).toEqual([0, 0, 0]);
    }
    toys.update(offset(site, 0.85), DT);
    toys.update(offset(site, 0.42, 0.42), DT); // Outside the circle on its diagonal.
    expect(rotation(pivot)).toEqual([0, 0, 0]);
    const angles: number[] = [];
    for (let i = 0; i < 120; i++) {
      toys.update(offset(site, 0.48), DT);
      const [tilt, yaw, roll] = rotation(pivot);
      angles.push(site === top ? tilt : yaw);
      expect(site === top ? yaw : tilt).toBe(0);
      expect(roll).toBe(0);
      expect(pivot.position.equals(anchor)).toBe(true);
      expect(rotation(other)).toEqual([0, 0, 0]);
    }
    if (site === top) {
      expect(Math.max(...angles)).toBeGreaterThan(0.45);
      expect(Math.min(...angles)).toBeLessThan(-0.2);
    } else {
      expect(Math.max(...angles)).toBeGreaterThan(1);
      expect(Math.min(...angles)).toBeGreaterThanOrEqual(0);
    }
    expect(angles.slice(95).every(angle => angle === 0)).toBe(true);
  });

  it.each(FLOATING_PROP_SITES)("$kind ignores quick returns and boundary jitter, then replays once", site => {
    const toys = createFloatingProps(), reference = createFloatingProps();
    const pivot = toys.root.getObjectByName(site.kind)!;
    const control = reference.root.getObjectByName(site.kind)!;
    const near = offset(site, 0.50), outside = offset(site, 0.80);
    for (const set of [toys, reference]) {
      set.update(outside, DT);
      set.update(near, DT);
    }
    const first = rotation(pivot);
    for (let i = 0; i < 140; i++) {
      // Cross the release radius once during the pulse, then only the approach radius.
      const dx = i === 2 ? 0.80 : i % 2 === 0 ? 0.57 : 0.53;
      toys.update(offset(site, dx), DT);
      reference.update(near, DT);
      expect(rotation(pivot)).toEqual(rotation(control));
    }
    toys.update(outside, DT);
    toys.update(near, DT);
    expect(rotation(pivot)).toEqual(first);
    expect(first.some(angle => Math.abs(angle) > 0)).toBe(true);
  });

  it.each(FLOATING_PROP_SITES)("$kind freezes on zero ticks and forgets the visit on reset or growth", site => {
    const toys = createFloatingProps(), reference = createFloatingProps();
    const pivot = toys.root.getObjectByName(site.kind)!;
    const outside = offset(site, 0.85);
    for (const set of [toys, reference]) {
      set.update(outside, DT);
      set.update(site, 0.1);
    }
    const held = rotation(pivot);
    expect(held.some(angle => Math.abs(angle) > 0)).toBe(true);
    for (const dt of [0, 0, -1, NaN, Infinity]) {
      toys.update(outside, dt);
      expect(rotation(pivot)).toEqual(held);
    }
    toys.update(site, DT);
    reference.update(site, DT);
    expect(rotation(pivot)).toEqual(rotation(reference.root.getObjectByName(site.kind)!));
    toys.reset();
    toys.update(site, DT);
    expect(rotation(pivot)).toEqual([0, 0, 0]);
    toys.update(outside, DT);
    toys.update(site, 0.1);
    expect(rotation(pivot)).toEqual(held);
    toys.update(null, DT);
    toys.update(site, DT);
    expect(rotation(pivot).every(angle => angle === 0)).toBe(true);
  });

  it.each([[320, 568], [568, 320]])("moves the peg and sail tip across phone pixels at %i×%i", (width, height) => {
    const obstacles = obstaclesFor(LEVEL, { kidsGate: "closed", frontExit: "closed" });
    for (const site of FLOATING_PROP_SITES) {
      const toys = createFloatingProps();
      const duck = offset(site, 0.43, 0.24);
      const follow = new FollowCamera();
      follow.setViewport(width, height, true);
      follow.lookAlong(-Math.PI / 2);
      const pose = follow.update("duck", { ...duck, y: CHARACTER_RADIUS.duck }, DT, obstacles);
      const camera = new THREE.PerspectiveCamera(pose.fov, width / height, 0.05, 200);
      camera.position.set(pose.eye.x, pose.eye.y, pose.eye.z);
      camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
      camera.filmOffset = (pose.horizontalShift ?? 0) * camera.getFilmWidth();
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();

      const feature = toys.root.getObjectByName(site.kind)!.children[1] as THREE.Mesh;
      const positions = feature.geometry.getAttribute("position");
      const tip = new THREE.Vector3(0, -Infinity, 0);
      for (let i = 0; i < positions.count; i++) {
        if (positions.getY(i) > tip.y) tip.fromBufferAttribute(positions, i);
      }
      const projectTip = () => feature.localToWorld(tip.clone()).project(camera);
      const before = projectTip();
      toys.update(offset(site, 0.85), DT);
      for (let i = 0; i < (site === top ? 6 : 45); i++) toys.update(duck, DT);
      const after = projectTip();
      for (const point of [before, after]) expect(Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z))).toBeLessThan(1);
      expect(Math.hypot((after.x - before.x) * width / 2, (after.y - before.y) * height / 2)).toBeGreaterThan(3);
    }
  });

  it("uses fixed opaque meshes and releases each owned resource once", () => {
    const scene = new THREE.Scene();
    const toys = createFloatingProps();
    scene.add(toys.root);
    const parts = toys.root.children.flatMap(pivot => pivot.children) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>[];
    expect(parts).toHaveLength(4);
    const triangles = parts.reduce((sum, p) => sum + (p.geometry.index?.count ?? p.geometry.getAttribute("position").count) / 3, 0);
    expect(triangles).toBeLessThanOrEqual(80);
    expect(parts.every(p => !p.castShadow && !p.material.transparent && p.material.map === null)).toBe(true);
    const resources = new Set(parts.flatMap(p => [p.geometry, p.material]));
    const releases = [...resources].map(resource => vi.spyOn(resource, "dispose"));
    for (let i = 0; i < 100; i++) toys.update(i % 2 === 0 ? top : boat, DT);
    expect(toys.root.children.flatMap(pivot => pivot.children).map(p => p.uuid)).toEqual(parts.map(p => p.uuid));
    toys.dispose();
    toys.dispose();
    expect(scene.children).toHaveLength(0);
    for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
  });
});
