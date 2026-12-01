// Small light-only silhouettes keep the player's cast shadow affordable. They
// are never camera-visible and never participate in label occlusion/collision.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CharacterId } from "../core/types";

export const CONTACT_SHADOW_LAYER = 1;

export function createPlayerShadow(id: CharacterId, height: number): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const sphere = (scale: [number, number, number], at: [number, number, number]) => {
    parts.push(new THREE.SphereGeometry(1, 8, 4).scale(...scale).translate(...at));
  };
  const capsule = (radius: number, length: number, x: number, y: number) => {
    parts.push(new THREE.CapsuleGeometry(radius, length, 2, 8).translate(x, y, 0));
  };
  if (id === "duck") {
    sphere([.08, .09, .13], [0, -.05, 0]);
    sphere([.067, .07, .067], [0, .075, .035]);
    sphere([.043, .025, .035], [0, .055, .115]);
  } else {
    sphere([height * .105, height * .105, height * .105], [0, height * .38, 0]);
    capsule(height * .115, height * .20, 0, height * .03);
    for (const side of [-1, 1]) {
      capsule(height * .045, height * .30, side * height * .065, -height * .30);
      capsule(height * .035, height * .25, side * height * .155, 0);
    }
  }
  const geometry = mergeGeometries(parts)!;
  parts.forEach(part => part.dispose());
  // The shadow renderer substitutes its own depth material. depthWrite=false
  // prevents the light-only mesh being treated as a visible label occluder.
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ depthWrite: false }));
  mesh.name = `player_shadow_${id}`;
  mesh.userData.sentoShadowProxy = true;
  mesh.layers.set(CONTACT_SHADOW_LAYER);
  mesh.castShadow = true;
  return mesh;
}
