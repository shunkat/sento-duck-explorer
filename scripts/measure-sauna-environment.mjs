// Inspect the actual new GLB. Image decoding is skipped, geometry/transforms are real.
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const path = 'public/models/sento_environment.glb';
const bytes = fs.readFileSync(path);
const world = JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
const gltf = await new GLTFLoader().register(() => ({name:'skip_image_decode_for_geometry',loadTexture:async()=>new THREE.Texture()}))
 .parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
const bounds = new THREE.Box3().setFromObject(gltf.scene,true);
let triangles=0,architecture=0,vertices=0,finite=true;
gltf.scene.traverse(o=>{if(!o.isMesh)return;
 const p=o.geometry.getAttribute('position');vertices+=p.count;
 const count=(o.geometry.index?.count??p.count)/3;triangles+=count;
 let npc=false;for(let a=o;a;a=a.parent)if(a.name.startsWith('npc_slot_'))npc=true;
 if(!npc)architecture+=count;
 for(let i=0;i<p.count;i++)if(![p.getX(i),p.getY(i),p.getZ(i)].every(Number.isFinite))finite=false;
});
const measured={sha256:crypto.createHash('sha256').update(bytes).digest('hex'),glb_bytes:bytes.length,glb_mb:bytes.length/1e6,
 triangles,architecture_triangles:architecture,npc_triangles:triangles-architecture,vertices,materials:world.materials.length,
 textures:world.textures.length,images:world.images.length,finite_vertices:finite,
 bounds:{min:bounds.min.toArray(),max:bounds.max.toArray()},width:bounds.max.x-bounds.min.x,
 depth:bounds.max.z-bounds.min.z,height:bounds.max.y-bounds.min.y,
 measured_date:'2026-12-04',tool:'Three.js GLTFLoader actual geometry, image decoding skipped; lossless decoded-pixel equality recorded in packing audit'};
fs.writeFileSync('assets/sauna-tiered/measurements.json',JSON.stringify(measured,null,2)+'\n');
const manifest=JSON.parse(fs.readFileSync('assets/manifest.json','utf8'));
const a=manifest.assets.sento_environment;
a.revision='sauna-six-tier-v01';
a.limits={triangles:28000,architecture_triangles:16000,materials:25,textures:30,texture_px:2172,glb_mb:9};
a.measured={...a.measured,...measured,max_width:measured.width};
a.quality_record='assets/sauna-tiered/measurements.json';
a.notes='Original six-tier sauna, broad stair and dark dedicated finishes. Local Blender patch preserves all other-room materials/textures and NPC mesh bytes; six gallery placement frames updated. Historical neck/ceramic evidence remains on archived revisions.';
fs.writeFileSync('assets/manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify(measured));
