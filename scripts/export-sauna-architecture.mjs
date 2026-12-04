// Export the exact shared runtime geometry for the localized Blender patch.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { build } from 'rolldown';
const output = process.argv[2] ?? '.local/sauna-environment/manifest.json';
const bundle = await build({ input: 'src/view/saunaArchitecture.ts', platform: 'node', write: false, output: { format: 'esm' } });
const chunk = bundle.output.find(x => x.type === 'chunk');
const view = await import('data:text/javascript;base64,' + Buffer.from(chunk.code).toString('base64'));
const levelBundle = await build({ input: 'src/level/sauna.ts', platform: 'node', write: false, output: { format: 'esm' } });
const levelChunk = levelBundle.output.find(x => x.type === 'chunk');
const level = await import('data:text/javascript;base64,' + Buffer.from(levelChunk.code).toString('base64'));
const data = { room: level.SAUNA_ROOM, ceiling: level.SAUNA_CEILING_Y, tiers: level.SAUNA_TIERS,
  steps: level.SAUNA_STEPS, gallery: level.SAUNA_GALLERY, npcs: level.SAUNA_NPC_ANCHORS,
  materials: view.SAUNA_MATERIALS, boxes: view.SAUNA_BOXES };
data.sha256 = crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
fs.mkdirSync(new URL('.', 'file://' + process.cwd() + '/' + output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(data, null, 2) + '\n');
console.log(JSON.stringify({sha256:data.sha256, pieces:data.boxes.length, tiers:data.tiers.length, npcs:data.npcs.length}));
