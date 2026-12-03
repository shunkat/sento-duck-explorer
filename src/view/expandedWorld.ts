import * as THREE from "three";
import { hallX, hallZ } from "../level/expansion";
import { LEVEL } from "../level/layout";
import { MAIN_BATH_DEPTH } from "../sim/bathing";
import type { AABB } from "../sim/geometry";
import { DRY_BORDER_TOP } from "./bathInterior";

/** Apply the same tile runs as collision to the installed copy of the baked GLB. */
export function expandWorld(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  const bath = LEVEL.duckWater[0]!;
  const border = LEVEL.decor.find(d => d.kind === "border" && d.box.minX <= bath.minX && d.box.maxX >= bath.maxX)!;
  // GLB vertices store the layout's tile corners as single-precision metres.
  const within = (b: AABB, x: number, z: number) => x >= Math.fround(b.minX) && x <= Math.fround(b.maxX)
    && z >= Math.fround(b.minZ) && z <= Math.fround(b.maxZ);
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const dryRim = node.name === "environment_static__ceramic_cream";
    const innerRim = node.name === "environment_static__ceramic_teal";
    const bounds = new THREE.Box3().setFromObject(node);
    if (!dryRim && !innerRim && bounds.min.x >= -1.5 && bounds.max.z <= 8.81) return;
    const geometry = node.geometry.clone();
    node.geometry = geometry;
    const position = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    const material = node.material;
    const density = !Array.isArray(material) && material.userData.uv_density;
    // Repeating surfaces were unwrapped in metres. Hand-painted pictures
    // and NPC skin atlases keep their authored UVs.
    const tiled = uv && typeof density === "number" && material.map
      && ["bath_floor","ceramic_cream","ceramic_teal","cedar","dark_cedar"].includes(material.name);
    const inverse = node.matrixWorld.clone().invert();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld);
      const x = hallX(point.x), z = hallZ(point.z);
      let y = point.y;
      // Keep the dry edging flush and recess the old inner lip below the
      // sloped lining that now supports shoes at the main bath entrance.
      if (dryRim && within(border.box,x,z) && Math.abs(y-border.height) < .00001) y = DRY_BORDER_TOP;
      if (innerRim && within(bath,x,z) && Math.abs(y) < .00001) y = -MAIN_BATH_DEPTH;
      if (tiled && (point.x !== x || point.y !== y || point.z !== z)) {
        const u = uv.getX(i), v = uv.getY(i);
        const matches = (a: number, b: number) => Math.abs(a-u) < .0001 && Math.abs(b-v) < .0001;
        if (matches(point.x*density, 1+point.z*density)) uv.setXY(i, x*density, 1+z*density);
        else if (matches(-point.z*density, 1-point.y*density)) uv.setXY(i, -z*density, v+(point.y-y)*density);
        else if (matches(point.x*density, 1-point.y*density)) uv.setXY(i, x*density, v+(point.y-y)*density);
      }
      point.set(x,y,z).applyMatrix4(inverse);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    position.needsUpdate = true;
    if (tiled) uv.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  });
}
