import * as THREE from "three";
import type { Vec2 } from "../core/types";
import { FLOATING_PROP_SITES } from "../level/floatingProps";

const APPROACH_RADIUS = 0.55;
const RELEASE_RADIUS = 0.75;

interface FloatMotion {
  site: (typeof FLOATING_PROP_SITES)[number];
  pivot: THREE.Group;
  duration: number;
  elapsed: number;
  inside?: boolean;
}

/** Two carved bath toys. Each has one fixed pivot at the waterline. */
export function createFloatingProps() {
  const root = new THREE.Group();
  root.name = "floating_props";
  const wood = new THREE.MeshLambertMaterial({ color: 0xe5b677 });
  const lacquer = new THREE.MeshLambertMaterial({ color: 0xb93e29 });
  const indigo = new THREE.MeshLambertMaterial({ color: 0x285185 });

  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.045, 0.075, 8), lacquer);
  top.position.y = 0.015;
  const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.032, 0.12, 5), wood);
  peg.position.y = 0.105;

  const hull = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.65, 0.07, 4), wood);
  hull.scale.set(0.095, 1, 0.18);
  hull.position.y = 0.01;
  const cloth = new THREE.Shape();
  cloth.moveTo(-0.065, 0.035);
  cloth.lineTo(-0.065, 0.22);
  cloth.lineTo(0.11, 0.065);
  cloth.closePath();
  const sail = new THREE.Mesh(new THREE.ExtrudeGeometry(cloth, { depth: 0.012, bevelEnabled: false }), indigo);
  sail.rotation.y = -Math.PI / 2;
  sail.position.x = 0.006;

  const floats: FloatMotion[] = FLOATING_PROP_SITES.map(site => {
    const pivot = new THREE.Group();
    pivot.name = site.kind;
    pivot.position.set(site.x, site.surfaceY, site.z);
    if (site.kind === "woodenTop") pivot.add(top, peg);
    else pivot.add(hull, sail);
    root.add(pivot);
    const duration = site.kind === "woodenTop" ? 1 : 1.5;
    return { site, pivot, duration, elapsed: duration };
  });

  return {
    root,
    /** Sample the active swimming Duck's XZ after movement. Pass simulated seconds only. */
    update(duck: Readonly<Vec2> | null, seconds: number): void {
      if (!Number.isFinite(seconds) || seconds <= 0) return;
      for (const f of floats) {
        if (duck) {
          const distanceSq = (duck.x - f.site.x) ** 2 + (duck.z - f.site.z) ** 2;
          if (distanceSq <= APPROACH_RADIUS ** 2) {
            // A first sample inside is a placement. Only a crossing is a nudge.
            if (f.inside === false && f.elapsed === f.duration) f.elapsed = 0;
            f.inside = true;
          } else if (f.inside === undefined || distanceSq >= RELEASE_RADIUS ** 2) {
            f.inside = false;
          }
        } else {
          f.inside = undefined;
        }

        if (f.elapsed === f.duration) continue;
        f.elapsed = duck ? Math.min(f.elapsed + seconds, f.duration) : f.duration;
        const t = f.elapsed / f.duration;
        if (f.site.kind === "woodenTop") {
          f.pivot.rotation.x = 0.7 * Math.sin(4 * Math.PI * t) * (1 - t) ** 2;
        } else {
          f.pivot.rotation.y = 0.575 * (1 - Math.cos(2 * Math.PI * t));
        }
      }
    },
    /**
     * Forget the previous approach. Pass the swimmer when play resumes: its still
     * position is the placement, so the first fresh stroke inside is a crossing.
     */
    reset(duck: Readonly<Vec2> | null = null): void {
      for (const f of floats) {
        f.inside = duck ? (duck.x - f.site.x) ** 2 + (duck.z - f.site.z) ** 2 <= APPROACH_RADIUS ** 2 : undefined;
        f.elapsed = f.duration;
        f.pivot.rotation.set(0, 0, 0);
      }
    },
    dispose(): void {
      if (!floats.length) return;
      floats.length = 0;
      root.removeFromParent();
      root.clear();
      for (const part of [top, peg, hull, sail]) part.geometry.dispose();
      for (const material of [wood, lacquer, indigo]) material.dispose();
    },
  };
}
