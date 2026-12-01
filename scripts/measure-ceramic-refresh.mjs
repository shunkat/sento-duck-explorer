// Read the exported GLBs with the runtime loader; only image decoding is stubbed.
// node scripts/measure-ceramic-refresh.mjs [output.json]
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

function imageSize(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  }
  if (bytes[0] === 255 && bytes[1] === 216) {
    let p = 2;
    while (p < bytes.length) {
      if (bytes[p++] !== 255) continue;
      while (bytes[p] === 255) p++;
      const marker = bytes[p++];
      if (marker === 216 || marker === 217 || marker === 1) continue;
      const n = bytes.readUInt16BE(p);
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
        return [bytes.readUInt16BE(p + 5), bytes.readUInt16BE(p + 3)];
      }
      p += n;
    }
  }
  throw new Error('Unsupported embedded image or missing dimensions');
}

const result = {};
for (const file of readdirSync('public/models').filter(f => f.endsWith('.glb')).sort()) {
  const bytes = readFileSync(`public/models/${file}`);
  const n = bytes.readUInt32LE(12), doc = JSON.parse(bytes.subarray(20, 20 + n));
  const bin = bytes.subarray(28 + n);
  const loader = new GLTFLoader().register(() => ({
    name: 'measure_without_image_decode', loadTexture: async () => new THREE.Texture(),
  }));
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true), dimensions = box.getSize(new THREE.Vector3());
  let triangles = 0, vertices = 0, architecture = 0, finite = true;
  scene.traverse(node => {
    if (!node.isMesh) return;
    const p = node.geometry.getAttribute('position');
    const count = (node.geometry.index?.count ?? p.count) / 3;
    triangles += count; vertices += p.count;
    finite &&= [...p.array, ...node.matrixWorld.elements].every(Number.isFinite);
    let npc = false;
    for (let a = node; a; a = a.parent) npc ||= a.name.startsWith('npc_slot_');
    if (!npc) architecture += count;
  });
  const sizes = (doc.images ?? []).map(img => {
    if (img.uri || img.bufferView === undefined) throw new Error(`${file}: external image`);
    const view = doc.bufferViews[img.bufferView];
    return imageSize(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
  });
  if (!finite) throw new Error(`${file}: nonfinite geometry`);
  result[file.slice(0, -4)] = {
    height: dimensions.y, width: dimensions.x, depth: dimensions.z,
    max_width: Math.max(dimensions.x, dimensions.z), triangles, vertices,
    materials: (doc.materials ?? []).length, textures: (doc.textures ?? []).length,
    images: sizes.length, texture_px: Math.max(0, ...sizes.flat()), image_sizes: sizes,
    bounds: { min: box.min.toArray(), max: box.max.toArray() },
    glb_bytes: bytes.length, glb_mb: bytes.length / 1_000_000,
    sha256: createHash('sha256').update(bytes).digest('hex'), finite_vertices: finite,
    ...(file === 'sento_environment.glb' ? { architecture_triangles: architecture, npc_triangles: triangles - architecture } : {}),
    measured_date: '2026-12-01', tool: 'Three.js GLTFLoader actual geometry; image decoding skipped; embedded image headers measured',
  };
}
const output = resolve(process.argv[2] ?? 'assets/ceramic-refresh/measurements.json');
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(Object.fromEntries(Object.entries(result).map(([id, r]) => [id, {
  triangles: r.triangles, materials: r.materials, images: r.images, bytes: r.glb_bytes,
}]))));
