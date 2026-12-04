# Six-tier dark timber sauna

This revision was implemented directly by Codex under the user's specific authorization on 2026-12-04. It is original game geometry authored through Blender, not a Kiro-generated asset or a reproduction of a particular facility. Existing Quaternius visitors, Poly Haven wood maps and all composite licenses retain their original attributions in `public/models/sento_environment.LICENSE.txt`.

`src/level/sauna.ts` owns metre dimensions, foot terraces, access steps, the separate gallery and visitor placement frames. `src/view/saunaArchitecture.ts` derives the visible carpentry from that contract. `geometry.json` records the exact exported boxes and dedicated finishes. The same manifest drives the fallback and Blender geometry, so a failed model load cannot restore the old three flat benches.

The room has six seat surfaces, separate foot terraces, a broad stair and an upper side gallery with the three Child-only gaps. Five seated visitors retain their original 0.9 scale and 0.405 m seat rise; the standing visitor retains its real standing model. High and far models inherit the same six relocated frames. The uppermost tier has a backrest; the lower five remain an open bank of timber seating. Dark solid ceiling backing prevents sky from showing through the narrow board joints.

Dark wood, charcoal lining and low-power amber light are local to this room. The shared cedar material, bath lighting and overall exposure remain unchanged. Only the small recessed diffusers emit light; timber is not emissive. Sauna fog uses a muted warm brown to preserve steam without washing the room pale blue. The sauna notice is remounted on the entrance wall.

## Reproduction and evidence

Run from the repository root:

```sh
node scripts/export-sauna-architecture.mjs
blender --background --python scripts/build-sauna-environment.py -- --manifest .local/sauna-environment/manifest.json --source assets/sauna-tiered/baseline/sento_environment.glb
python scripts/pack-sauna-environment.py .local/sauna-environment/sento_environment.glb public/models/sento_environment.glb assets/sauna-tiered/packing.json
node scripts/measure-sauna-environment.mjs
```

To retain the existing whole-scene geometry budget, small timber/diffuser bevels are omitted and ordinary floorboards use a wider 22 cm nominal pitch (seat boards retain their original pitch). The generator removes only complete faces covered by another solid in a compatible visibility part, retaining exposed faces and cutaway caps. This removes 3,316 triangles from the initial sauna candidate without moving any terrace, seat, stair or visitor. The measured animated seated model extends 0.484 m forward from its placement center; the front collision envelope now protects 0.50 m even for the narrower gallery seats, while preserving the 0.60 m gaps.

The packing command requires Pillow. The Blender command saves a private editable patch under `.local/sauna-environment/`; its reproducible source is the committed script and manifest. The archived `baseline/sento_environment.glb` is the exact previous neck-correction revision. Historical ceramic, neck and gameplay records continue to name their original revisions.

The first stage locally clips only the old sauna architecture; it preserves the shared west wall and all unrelated geometry. `patch-contract.json` fingerprints the changed architecture nodes. `audit.json` distinguishes that append-only Blender merge from final delivery packing. The latter removes unreachable geometry records and recompresses PNG files losslessly. For every image, `packing.json` records source/output encoded hashes and the hash of exactly equal decoded mode, dimensions and pixel bytes. Every retained geometry buffer-view payload is also compared byte for byte. PNG encoding and buffer offsets change; appearance and geometry do not.

`measurements.json` measures the final shipped GLB. Its 24,178 triangles include 12,021 architectural triangles and the unchanged 12,157 visitor triangles. The environment allocation is updated to 28,000 triangles, 16,000 architecture triangles and 25 materials for the larger room. The 9 MB environment download cap and whole-scene 60,000 triangle / 120 draw-call / 12 MB initial-download budgets are unchanged. No texture resolution is reduced.

The geometry tests raycast the real exported GLB and fallback at all six foot/seat levels, every stair and all three narrow gaps, and check the near/far visitor placement contract. These are offline geometry checks, not a claim of a completed normal-input playthrough. Parent inspection of actual renderer images is separately recorded privately; remaining normal movement, phone and final route acceptance belongs to the existing verification owner.

## Visual references, viewed only

The official six-tier room photograph from [Asaka Sauna Nagomi](https://asaka-sauna-nagomi.com/saunas/) informed the broad horizontal seating, open stepped structure, dark ceiling and recessed warm lighting. Its [six-tier photograph](https://asaka-sauna-nagomi.com/wp-content/uploads/2023/11/sauna-man-01.jpg) and [separate dark room](https://asaka-sauna-nagomi.com/wp-content/uploads/2023/12/sauna-man-08.jpg) were viewed as different examples. [Gamounoyu's official sauna page](https://www.gamounonoyu.net/hotspring/grandbath/sauna/) provided supplementary carpentry reference. Photos, logos and facility-specific designs are not included in the game. Dimensions are original game decisions, not measurements claimed from those photographs.
