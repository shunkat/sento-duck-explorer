# Character surface revision

These ten editable Blender files and runtime GLBs refine the existing cast.
They are not newly generated people or a replacement art direction.

The two playable humans retain their accepted mesh, UVs, rig, skin weights,
outfit names and sockets. Their surfaces now distinguish skin, hair and fabric
with two compact 512 px roughness/metalness maps per character. The existing
1024 px face and clothing color maps retain their painted features.

Each of the four NPCs, including the tattooed visitor, has matching near and far
exports. Weighted contour relaxation softens coarse body edges while
protecting the complete head, hair, facial anatomy and hand shapes. Shared geometric positions move
together across UV seams. Their source frames and exact bounding envelopes are
retained. The original source-transferred smooth normals and texture coordinates
remain in use. Each NPC receives a 256 px roughness/metalness atlas.

A whole-body subdivision experiment softened the separate eyes and brows too
much; relaxing thin hair shells also risked scalp intersections. Both were
rejected. The accepted revision retains the head geometry and existing polygon
allocation for every model. The character improvements are deliberately more
restrained than the rebuilt ceramic environment and water.

## Reproduction

From the repository root:

```sh
Blender --background --python-exit-code 1 --python scripts/rebuild-character-materials.py -- --render
```

The script reads the preserved `c132d40` runtime inputs from Git, saves packed
editable sources here and writes the ten corresponding runtime GLBs. `--only`
limits the model IDs. The image pairs use the same studio setup and render the
actual exported GLB after reimport; they do not represent gameplay lighting.
Image metadata is removed after rendering.

Each model JSON records its source/output hashes, material maps and geometry.
`complete.json` identifies the exact files used by environment integration.
`geometry-audit.json` measures actual Three.js-loaded geometry with image decoding
stubbed; `editable-audit.json` checks packed images after reopening each Blend.
Character rig and outfit behavior remain covered by the existing human tests.
The final game camera, normal-input play and device performance belong to the
combined release verification.

## Provenance

The playable humans retain their Meshy-derived CC BY 4.0 provenance and original
project-authored face/outfit work. NPCs retain the Quaternius CC0 source geometry
and project MIT adaptations; the tattoo artwork remains the original project
art. The new surface processing and compact maps are project-authored. Existing
per-model license notices continue to apply. No external downloads or paid
generation were used for this revision.
