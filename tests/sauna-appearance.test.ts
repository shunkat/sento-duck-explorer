import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { pngPixels } from "./helpers/pngPixels";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { SAUNA_TIERS, SAUNA_STEPS, SAUNA_NPC_ANCHORS, SAUNA_CROWD_GAPS, SAUNA_CEILING_Y } from "../src/level/sauna";
import { createSaunaFallback, finishSaunaMaterials } from "../src/view/saunaAppearance";
import { SAUNA_BOXES } from "../src/view/saunaArchitecture";
import { WorldEnvironment } from "../src/view/worldEnvironment";
import { ModelLibrary } from "../src/view/models";
import { NPC_LOD_IDS } from "../src/view/backgroundNpcs";
const read = (p: string) => readFileSync(new URL('../'+p,import.meta.url));
const doc = (b: Buffer) => JSON.parse(b.subarray(20,20+b.readUInt32LE(12)).toString());
const parse = async (b: Buffer) => (await new GLTFLoader().register(() => ({ name: "geometry_without_image_decode", loadTexture: async () => new THREE.Texture() }))
  .parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength) as ArrayBuffer, "")).scene;
let world: THREE.Group;
beforeAll(async () => { world = await parse(read('public/models/sento_environment.glb'));world.updateMatrixWorld(true); });
function support(root: THREE.Object3D,x: number,z: number): number {
  root.updateMatrixWorld(true);
  const meshes: THREE.Object3D[]=[];
  root.traverse(o=>{if(!(o instanceof THREE.Mesh))return;
    for(let p: THREE.Object3D|null=o;p;p=p.parent)if(p.name.startsWith('npc_') || p.name==='sauna_ceiling' || p.name==='environment_ceiling')return;
    meshes.push(o);
  });
  return new THREE.Raycaster(new THREE.Vector3(x,3.0,z),new THREE.Vector3(0,-1,0)).intersectObjects(meshes,false)[0]!.point.y;
}
describe('six-tier sauna production geometry',()=>{
 it('supports every foot terrace, stair and child gap at the shared simulation height in real GLB and fallback',()=>{
  const fallback=createSaunaFallback().root;
  for(const root of [world,fallback]) {
   for(const tier of SAUNA_TIERS)expect(support(root,tier.foot.minX+.32,1.5)).toBeCloseTo(tier.floorY,4);
   for(const step of SAUNA_STEPS)expect(support(root,step.box.minX+.10,3.2)).toBeCloseTo(step.top,4);
   for(const gap of SAUNA_CROWD_GAPS)expect(support(root,gap.box.minX+.1,-1.05)).toBeCloseTo(1.75,4);
   for(const tier of SAUNA_TIERS)expect(support(root,tier.seat.minX+.18,1.6)).toBeCloseTo(tier.seatY,4);
  }
 });
 it('preserves other-room materials/images and links current bytes to a factual new audit',()=>{
  const oldBytes=read('assets/sauna-tiered/baseline/sento_environment.glb'),baseline=doc(oldBytes);
  const bytes=read('public/models/sento_environment.glb'),current=doc(bytes);
  const audit=JSON.parse(read('assets/sauna-tiered/audit.json').toString());
  expect(current.materials.slice(0,baseline.materials.length)).toEqual(baseline.materials);
  expect(current.images.map(({bufferView: _view,...rest}: {bufferView:number})=>rest)).toEqual(baseline.images.map(({bufferView: _view,...rest}: {bufferView:number})=>rest));
  expect(current.textures).toEqual(baseline.textures);
  const imageBytes=(file:Buffer,g:ReturnType<typeof doc>,i:number)=>{
    const start=20+file.readUInt32LE(12)+8,v=g.bufferViews[g.images[i].bufferView];
    return file.subarray(start+(v.byteOffset??0),start+(v.byteOffset??0)+v.byteLength);
  };
  // Both buffers include the decoded PNG header and every pixel byte.
  // Native exact byte comparison avoids generic deep traversal of large images.
  for(let i=0;i<baseline.images.length;i++) {
   const actual=pngPixels(imageBytes(bytes,current,i)),expected=pngPixels(imageBytes(oldBytes,baseline,i));
   expect(actual.equals(expected),`image ${i}: decoded header and pixels`).toBe(true);
  }

  const packing=JSON.parse(read('assets/sauna-tiered/packing.json').toString());
  expect(packing.output_sha256).toBe(audit.output_sha256);
  expect(packing.geometry_payload_bytes_identical).toBe(true);
  expect(packing.images).toHaveLength(baseline.images.length);
  expect(packing.images.every((i:{decoded_pixels_identical:boolean})=>i.decoded_pixels_identical)).toBe(true);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(audit.output_sha256);
  for(const material of current.materials.filter((m:{name:string})=>m.name.startsWith('sauna_')))
    if(material.name!=='sauna_lamp')expect(material.emissiveFactor??[0,0,0]).toEqual([0,0,0]);
  expect(SAUNA_BOXES.filter(b=>b.material==='sauna_lamp').every(b=>b.height<=.26)).toBe(true);
  const shared=new THREE.MeshStandardMaterial({name:'cedar',envMapIntensity:.8});
  const local=new THREE.MeshStandardMaterial({name:'sauna_wood',envMapIntensity:.8});
  const group=new THREE.Group();group.add(new THREE.Mesh(new THREE.BoxGeometry(),shared),new THREE.Mesh(new THREE.BoxGeometry(),local));
  finishSaunaMaterials(group);expect(shared.envMapIntensity).toBe(.8);expect(local.envMapIntensity).toBe(.12);
 });
 it('keeps six relocated high/far visitors on the gallery floor below its raised ceiling',async()=>{
  const lib=new ModelLibrary({loadAsync:async url=>({scene:await parse(read('public/models/'+url+'.glb'))}),parseAsync:async()=>({scene:world})});
  for(const id of ['sento_environment',...NPC_LOD_IDS])await lib.load(id,id);
  const parent=new THREE.Group(),fallback=new THREE.Group();parent.add(fallback);
  const adapter=new WorldEnvironment(parent,fallback);adapter.use(lib);expect(adapter.active).toBe(true);
  for(const a of SAUNA_NPC_ANCHORS) {
   const slot=parent.getObjectByName('npc_slot_'+a.slot)!;
   expect(slot.position.toArray()).toEqual([a.x,a.floorY,a.z]);
   for(const name of ['npc_high_','npc_far_']){
    const bounds=new THREE.Box3().setFromObject(slot.getObjectByName(name+a.slot)!,true);
    expect(bounds.min.y).toBeCloseTo(a.floorY,2);expect(bounds.max.y).toBeLessThan(SAUNA_CEILING_Y);
   }
  }
 });
});
