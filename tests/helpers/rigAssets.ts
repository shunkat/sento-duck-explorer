import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Mesh, Ray, Texture, Triangle, Vector3, type Object3D, type SkinnedMesh } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { HumanId } from "../../src/core/types";
import { ModelLibrary } from "../../src/view/models";
import type { GameScene } from "../../src/view/scene";

export async function loadRigAsset(id: HumanId | "towel" | "sento_environment"): Promise<Object3D> {
  const dir = id === "sento_environment" ? "public/models" : process.env.HUMAN_RIG_SOURCE_DIR ?? "public/models";
  const bytes = readFileSync(resolve(dir, `${id}.glb`));
  const loader = new GLTFLoader().register(() => ({ name: "rig_skip_image_decode", loadTexture: async () => new Texture() }));
  return (await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, "")).scene;
}

export async function attachCotton(scene: GameScene, id: HumanId) {
  const source = await loadRigAsset("towel");
  const lib = new ModelLibrary({loadAsync: async () => ({scene: source}), parseAsync: async () => ({scene: source})});
  await lib.load("towel", "cotton");
  scene.useModels(lib);
  return (scene as unknown as {towels: Record<HumanId, Object3D>}).towels[id];
}

export function cottonVertices(towel: Object3D, step = 1): Vector3[] {
  const vertices: Vector3[] = [];
  towel.traverse(part => {
    if (!(part instanceof Mesh)) return;
    for (let i=0; i<part.geometry.getAttribute("position").count; i+=step)
      vertices.push(part.localToWorld(part.getVertexPosition(i,new Vector3())));
  });
  return vertices;
}

/** Index the cloth in the same mesh order as cottonVertices. The palm can
 * touch the middle of a folded face, not just a vertex or the cloth origin. */
export function cottonGrip(towel: Object3D) {
  const triangles: [number,number,number][] = [];
  let offset = 0;
  towel.traverse(part => {
    if (!(part instanceof Mesh)) return;
    const g = part.geometry, count = g.index?.count ?? g.attributes.position!.count;
    const at = (i: number) => offset + (g.index?.getX(i) ?? i);
    for (let i=0; i<count; i+=3) triangles.push([at(i),at(i+1),at(i+2)]);
    offset += g.attributes.position!.count;
  });
  const patch = new Triangle(), contact = new Vector3();
  return (palm: Vector3, cloth: Vector3[]) => {
    let nearest = Infinity;
    for (const [a,b,c] of triangles) {
      patch.set(cloth[a]!,cloth[b]!,cloth[c]!).closestPointToPoint(palm,contact);
      nearest = Math.min(nearest,palm.distanceTo(contact));
    }
    return nearest;
  };
}

/** Include whole skin triangles wherever any joint weight belongs to the head. */
export function headVertices(skin: SkinnedMesh) {
  const bones=skin.geometry.attributes.skinIndex!, weights=skin.geometry.attributes.skinWeight!, index=skin.geometry.index!;
  const head=skin.skeleton.bones.findIndex(b=>b.name==="head");
  const onHead=Array.from({length:bones.count},(_,i)=>[0,1,2,3].some(k=>
    bones.getComponent(i,k)===head && weights.getComponent(i,k)>.001));
  const ids = new Set<number>();
  for (let i=0;i<index.count;i+=3) {
    const tri=[index.getX(i),index.getX(i+1),index.getX(i+2)];
    if (tri.some(j=>onHead[j])) tri.forEach(j=>ids.add(j));
  }
  return () => Array.from(ids,i=>skin.getVertexPosition(i,new Vector3()).applyMatrix4(skin.matrixWorld));
}

/** Cast from the cotton to the posed chest, excluding the gripping arm. */
export function chestContact(root: Object3D, skin: SkinnedMesh) {
  const index = skin.geometry.index!, bones = skin.geometry.getAttribute("skinIndex");
  const torso: [number,number,number][] = [];
  for (let n=0; n<index.count; n+=3) {
    const tri: [number,number,number] = [index.getX(n),index.getX(n+1),index.getX(n+2)];
    if (tri.every(i=>["spine","hips"].includes(skin.skeleton.bones[bones.getX(i)]!.name))) torso.push(tri);
  }
  return (cloth: Vector3[]) => {
    const vertices = new Map<number,Vector3>();
    const vertex = (i: number) => {
      let p = vertices.get(i);
      if (!p) {
        p = root.worldToLocal(skin.localToWorld(skin.getVertexPosition(i,new Vector3())));
        vertices.set(i,p);
      }
      return p;
    };
    const posed = torso.map(([a,b,c])=>new Triangle(vertex(a),vertex(b),vertex(c)));
    const ray = new Ray(new Vector3(),new Vector3(0,0,-1)), hit = new Vector3();
    const signed: number[] = [];
    for (const p of cloth) {
      const local = root.worldToLocal(p.clone());
      ray.origin.set(local.x,local.y,1);
      let surface = -Infinity;
      for (const t of posed) if (ray.intersectTriangle(t.a,t.b,t.c,false,hit)) surface=Math.max(surface,hit.z);
      if (Number.isFinite(surface)) signed.push(local.z-surface);
    }
    return signed;
  };
}
