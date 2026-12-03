// Additional bath-hall visitors reuse the reviewed, static standing GLB.
// A separate pivot layers a brief startle over each visitor’s activity.
import * as THREE from "three";
import { bindActivity } from "./npcActivity";
import { bathFooting } from "../sim/bathing";
import type { Vec2 } from "../core/types";
import { segmentBlocked } from "../core/actions";
import type { Level } from "../level/layout";
import type { AABB } from "../sim/geometry";
import type { ModelLibrary } from "./models";

import { BATH_VISITORS } from "../level/visitors";
export { BATH_VISITORS } from "../level/visitors";
export const SURPRISE_RADIUS = 3;
export const SURPRISE_SECONDS = 1.6;
const HIGH_DISTANCE = 4;
const HIGH_LIMIT = 2;

interface Visitor {
  role: typeof BATH_VISITORS[number]["id"];
  activities: ReturnType<typeof bindActivity>[];
  anchor: THREE.Group;
  reaction: THREE.Group;
  fallback: THREE.Object3D;
  high?: THREE.Object3D;
  far?: THREE.Object3D;
  yaw: number;
  started: number;
  turnFrom: number;
  turnTo: number;
}

export class BathVisitors {
  private readonly visitors: Visitor[];
  private readonly sightBlockers: readonly AABB[];
  private highSource?: THREE.Object3D;
  private farSource?: THREE.Object3D;
  private readonly eye = new THREE.Vector3();
  private overview = true;

  constructor(parent: THREE.Object3D, level: Level) {
    // Standing adults can see over the low kids' partition. Full-height walls
    // and tall opaque furniture still prevent reacting through another room.
    const low = new Set(level.fixtures.filter(f => f.height <= 1.2).map(f => f.box));
    this.sightBlockers = level.walls.filter(w => !low.has(w));
    const group = new THREE.Group();
    group.name = "bath_visitors";
    parent.add(group);
    this.visitors = BATH_VISITORS.map(slot => {
      const anchor = new THREE.Group();
      anchor.name = `bath_visitor_${slot.id}`;
      anchor.position.set(slot.pos.x, bathFooting(level,slot.pos).ground, slot.pos.z);
      anchor.rotation.y = slot.yaw;
      const reaction = new THREE.Group();
      reaction.name = "reaction";
      const fallback = new THREE.Mesh(new THREE.CapsuleGeometry(.23, 1.05, 4, 8),
        new THREE.MeshStandardMaterial({ color: 0xcaa389, roughness: .85 }));
      fallback.position.y = .755;
      fallback.name = "visitor_fallback";
      reaction.add(fallback);
      anchor.add(reaction);
      group.add(anchor);
      return { role: slot.id, activities: [], anchor, reaction, fallback, yaw: slot.yaw, turnFrom: slot.yaw, turnTo: slot.yaw, started: -Infinity };
    });
  }

  use(lib: ModelLibrary): void {
    const high = lib.get("npc_bath_standing")?.root;
    const far = lib.get("npc_bath_standing_lod_far")?.root;
    if (high === this.highSource && far === this.farSource) return;
    this.highSource = high;
    this.farSource = far;
    for (const visitor of this.visitors) {
      visitor.activities = [];
      for (const detail of ["high", "far"] as const) {
        visitor[detail]?.removeFromParent();
        const source = detail === "high" ? high : far;
        const instance = source?.clone(true);
        if (instance) {
          instance.name = `visitor_${detail}`;
          instance.userData.source = source;
          visitor.reaction.add(instance);
          visitor.activities.push(bindActivity(instance,visitor.role));
        }
        visitor[detail] = instance;
      }
      visitor.fallback.visible = !high && !far;
    }
    this.updateDetail(this.eye, this.overview);
  }

  /** Called only for the real growth event, not for ordinary pickup/render. */
  onGrowth(pos: Vec2, now: number): void {
    for (const visitor of this.visitors) {
      const at = { x: visitor.anchor.position.x, z: visitor.anchor.position.z };
      if (Math.hypot(pos.x - at.x, pos.z - at.z) > SURPRISE_RADIUS
        || segmentBlocked(at, pos, this.sightBlockers)) continue;
      visitor.started = now;
      visitor.turnFrom = visitor.anchor.rotation.y;
      visitor.turnTo = Math.atan2(pos.x - at.x, pos.z - at.z);
    }
  }

  update(now: number): void {
    for (const visitor of this.visitors) {
      for (const pose of visitor.activities) pose(now);
      const elapsed = now - visitor.started;
      const active = elapsed >= 0 && elapsed < SURPRISE_SECONDS;
      if (!active) {
        visitor.started = -Infinity;
        visitor.anchor.rotation.y = visitor.yaw;
        visitor.reaction.position.set(0, 0, 0);
        visitor.reaction.rotation.set(0, 0, 0);
        continue;
      }
      // Quick startled recoil, a short hold, then a gentle return to standing.
      const strength = elapsed < .18 ? Math.sin(elapsed / .18 * Math.PI / 2)
        : elapsed < .55 ? 1 : Math.max(0, 1 - (elapsed - .55) / (SURPRISE_SECONDS - .55));
      const turn = Math.atan2(Math.sin(visitor.turnTo - visitor.turnFrom), Math.cos(visitor.turnTo - visitor.turnFrom));
      const home = Math.atan2(Math.sin(visitor.yaw - visitor.turnTo), Math.cos(visitor.yaw - visitor.turnTo));
      visitor.anchor.rotation.y = visitor.turnFrom + turn * THREE.MathUtils.smoothstep(elapsed, 0, .22)
        + home * THREE.MathUtils.smoothstep(elapsed, .55, SURPRISE_SECONDS);
      visitor.reaction.rotation.x = -.22 * strength;
      visitor.reaction.position.y = elapsed < .4 ? .075 * Math.sin(elapsed / .4 * Math.PI) : 0;
    }
  }

  /** Share authored meshes; cap close-detail visitors, use far meshes elsewhere. */
  updateDetail(eye: THREE.Vector3, overview: boolean): void {
    this.eye.copy(eye);
    this.overview = overview;
    const ordered = [...this.visitors].sort((a, b) => a.anchor.position.distanceToSquared(eye) - b.anchor.position.distanceToSquared(eye));
    let highCount = 0;
    for (const visitor of ordered) {
      const near = !overview && visitor.anchor.position.distanceTo(eye) <= HIGH_DISTANCE && highCount < HIGH_LIMIT;
      const high = !!visitor.high && (near || !visitor.far);
      if (high) highCount++;
      if (visitor.high) visitor.high.visible = high;
      if (visitor.far) visitor.far.visible = !high;
    }
  }

  reset(): void {
    for (const visitor of this.visitors) visitor.started = -Infinity;
    this.update(0);
  }
}
