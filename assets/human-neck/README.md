# NPC neck proportion correction

The user reported overly thick human necks on December 1, 2026. The affected
models are the four background adults: standing bath visitor, tattooed bath
visitor, seated sauna visitor and reception staff. Their near and far variants
now have a narrower neck with a smooth transition into the existing jaw and
shoulders. The playable child and adult already have narrow necks and are
unchanged.

The correction uses the ceramic release at `39b55e0` as its fixed input. A
smooth mask reduces neck width by up to 34% and depth by up to 14%, with
role-specific heights and depth centers. Near-model vertex bands around the
neck center measure approximately 18.4–18.7 cm before and 12.2–12.4 cm after.
These are vertex-band measurements, not exact anatomical cross sections.
Face-front and outer-shoulder masks protect the features adjoining the edit.
The detailed source normals follow the local inverse-transpose deformation.

Topology, UVs, all texture bytes, materials, body height, overall bounds and
placement transforms remain unchanged. Shared geometric positions on UV seams
receive the same deformation. The eight editable Blender masters contain the
same corrected positions as the distributed GLBs and retain packed textures.
Original Quaternius CC0 and project MIT provenance remains in each model's
license notice. No new external asset or paid generation was used.

## Reproduce

From the repository root, with Blender and the existing Node dependencies:

```sh
Blender --background --python-exit-code 1 --python scripts/refine-human-necks.py -- --render
python3 scripts/integrate-neck-models.py
node scripts/measure-ceramic-refresh.mjs assets/human-neck/quality/runtime-measurements.json
python3 scripts/record-neck-assets.py
```

Run this correction after the ceramic character/environment producers if those
historical producers are rerun. Every neck run reads the fixed baseline and does
not accumulate deformation. `--only` limits standalone asset IDs for local
iteration. The environment integrator patches the seven embedded near NPCs and
their source hashes, verifies every unrelated binary byte and JSON field, and
retains the building, image payloads and all node transforms exactly.

## Evidence and remaining verification

- [Before/after comparison](index.html): 4 roles × 2 distance variants × 3 views,
  with identical cameras, lighting and exposure; each actual GLB is reimported
  into Blender before rendering.
- `quality/<asset>.json`: input/output hashes, changed vertex counts, preserved
  bounds, triangle counts, neck-band measurements and editable source hashes.
- `quality/environment-audit.json`: exact scope of the embedded geometry patch.
- `quality/runtime-measurements.json`: actual Three.js-loaded model measurements.
- `baseline/`: previous runtime assets retained for the provenance/hash chain.

These are model and integration checks. Normal-input gameplay is reserved for
the existing final-play owner under `.kiro/steering/verification-ownership.md`.
The final check should include the standing/tattooed visitors, reception staff,
seated sauna visitors and their near/far transitions. This local correction
does not record user acceptance of the appearance or production publication.

Validation on December 1, 2026: 71 tests across the eight relevant asset, rig,
environment, visitor and scene-budget suites passed. The production build and
publication preflight passed; the build retains its existing large-chunk
advisory. An independent reviewer checked all eight exported meshes for finite
unit normals, unchanged vertex heights, local edit bounds and triangle
orientation, and reopened all eight Blender masters to validate packed images.
No collapsed/flipped triangles or required review findings were found. The
reviewer's decompressed Blend scan found no tested private path or email
markers. The environment remains 22,064 triangles; geometry budgets and draw
structure are unchanged. See `quality/validation.json` for the exact scope.
