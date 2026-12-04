import * as THREE from "three";
import { batchOpaqueMeshes } from "./staticMeshes";
import { SAUNA_NPC_ANCHORS, SAUNA_ROOM, SAUNA_TIERS } from "../level/sauna";
import { SAUNA_BOXES, SAUNA_MATERIALS, type SaunaMaterial } from "./saunaArchitecture";

/** The fallback uses the same authored carpentry manifest as the shipped GLB. */
export function createSaunaFallback(): { root: THREE.Group; roofs: THREE.Object3D[] } {
  const root = new THREE.Group(); root.name = "sauna_fallback";
  const upper = new THREE.Group(), ceiling = new THREE.Group();
  upper.name = "sauna_upper"; ceiling.name = "sauna_ceiling";
  root.add(upper, ceiling);
  const parts = { architecture: [] as THREE.Mesh[], upper: [] as THREE.Mesh[], ceiling: [] as THREE.Mesh[] };
  const materials = Object.fromEntries(Object.entries(SAUNA_MATERIALS).map(([name, s]) => [name,
    new THREE.MeshStandardMaterial({ name, color: s.color, roughness: s.roughness, envMapIntensity: .12,
      ...("emissive" in s ? { emissive: new THREE.Color(...s.emissive), emissiveIntensity: 1 } : {}),
    })])) as Record<SaunaMaterial, THREE.MeshStandardMaterial>;
  for (const b of SAUNA_BOXES) {
    const [x0, z0, x1, z1] = b.box;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, b.height, z1 - z0), materials[b.material]);
    mesh.name = b.name;mesh.position.set((x0 + x1) / 2, b.bottom + b.height / 2, (z0 + z1) / 2);
    parts[b.part].push(mesh);
  }
  root.add(...batchOpaqueMeshes(parts.architecture));
  upper.add(...batchOpaqueMeshes(parts.upper));
  ceiling.add(...batchOpaqueMeshes(parts.ceiling));
  // These are explicitly a load-failure stand-in, placed on the same floor frames.
  for (const a of SAUNA_NPC_ANCHORS) {
    const person = new THREE.Group();person.position.set(a.x, a.floorY, a.z);person.rotation.y = a.yaw;
    const material = new THREE.MeshStandardMaterial({ color: 0x9d7455, roughness: .92 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.17, a.standing ? .98 : .39, 4, 8), material);
    body.position.y = a.standing ? .85 : .78;
    const head = new THREE.Mesh(new THREE.SphereGeometry(.14, 10, 8), material);head.position.y = a.standing ? 1.57 : 1.24;
    person.add(body, head);root.add(person);
  }
  return { root, roofs: [upper, ceiling] };
}

/** Restrict the glossy room probe only on new sauna finishes, never shared cedar. */
export function finishSaunaMaterials(root: THREE.Object3D): void {
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m instanceof THREE.MeshStandardMaterial && m.name.startsWith("sauna_")) m.envMapIntensity = .12;
    }
  });
}

/** Low-power warm bounce close to the recessed strips; no extra shadow passes. */
export class SaunaLighting {
  readonly root = new THREE.Group();
  constructor() {
    this.root.name = "sauna_indirect_lighting";
    for (const tier of SAUNA_TIERS.filter(t => t.index % 2 === 1)) {
      const light = new THREE.PointLight(0xffbc70, 1.2, 2.4, 2);
      light.position.set(tier.seat.minX - .12, tier.seatY - .12, 1.30);
      this.root.add(light);
    }
    const entry = new THREE.PointLight(0xffcb89, 1.4, 2.0, 2);
    entry.position.set(12.53, 2.20, 2.68);this.root.add(entry);
  }
  update(overview: boolean): void { this.root.visible = !overview; }
}
export const isInSauna = (p: { x: number; z: number }): boolean => p.x >= SAUNA_ROOM.minX && p.x <= SAUNA_ROOM.maxX && p.z >= SAUNA_ROOM.minZ && p.z <= SAUNA_ROOM.maxZ;
