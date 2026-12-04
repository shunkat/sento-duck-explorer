# Progress and Verification Record

Last updated: 2026-11-21.

## Bath realism pilot — 2026-11-23, release candidate

The user approved a main-bath/washing-row pilot with Duck's existing appealing
shape retained, and explicitly authorized temporary Codex implementation.
Codex implemented scoped ceramic relief/wetness, water reflection normals and
movement wakes, local light fixtures, soft contact shading and a shaped room
probe. Original models, gameplay and input semantics are unchanged. One
independent Codex reviewer found no required issue; its budget-coverage advisory
was applied. This is not recorded as new Kiro work.

Automatic results and the fixed-version visual/normal-input release check are in
`docs/bath-realism-verification.md`. The integrated 410 cases are accounted for by
the full run and one corrected-fixture rerun. One normal-input growth-to-exit route,
F1/checkpoint restoration, new game and standard/lightweight rendering passed on
`2bd01d8`; the new integration review has no required findings. The user requested
production publication through the existing Pages path. Frame-time measurements,
physical-phone performance and expansion to the remaining rooms remain separate;
this record does not claim final user acceptance of the art or submission.

## Earlier summary (2026-11-21)

Four character/item models are integrated in the existing baseline. The local finishing branch additionally contains Duck eye refinement and two produced washing-station models registered for the five existing pairs. See the asset ledger and finishing entry below. Independent review and the deferred game-view checks remain pending for this batch; the rest of the environment, props, animation and presentation remain unfinished.

## Initial Spec snapshot (historical)

- **Spec**: requirements, design, and tasks written and revised after an independent review. Task 1 (local preparation) is done.
- **Real production: not started.** No reference image, no Image to 3D generation, no Blender file, and no GLB exists.
- **Image to 3D service: not selected.** Meshy is a candidate. No account, contract, payment, upload, or generation has been made. The public-terms survey (task 2.2) can proceed without an account and has not started.
- **Reference image method: provisional plan only.** The plan is a guide sheet, then painting over it (design). The user has not chosen a method.
- **Repository and code license:** public GitHub repository under MIT (`LICENSE`), with `origin/main`. Codex reports that an hourly Kiro Web task is active. Kiro did not verify the remote or the schedule itself.
- **Asset rights: unchecked**, because no assets exist. The repository's MIT license does not settle them (requirements 7.6).
- **Costume Contest presentation**: organised as a proposal in the design. Not adopted by the user and not implemented.
- **Reference machine for performance**: not chosen.

## What Kiro did (2026-11-20)

- Read `KIRO_HANDOFF.md`, both steering files, `docs/kiroween-review.md`, `docs/periodic-development.md`, `scripts/check-publication.py`, and the prototype progress record.
- Wrote `requirements.md`, `design.md`, `tasks.md`, and this file directly as the main agent. The spec sub-agent was not used, because it had failed earlier in this project, and the steering allows this fallback. Spec format validation was not available, so these files were not machine-validated.
- Created the templates `assets/ledger.csv`, `assets/manifest.json`, and `assets/README.md`.
- Revised the spec after the independent review:
  - updated the repository and license status, keeping asset rights separate from the code's MIT license;
  - split the decision status into user-confirmed game content, the accompaniment idea the user chose to consider, and provisional designs from steering;
  - made the pipeline impossible to skip with "not applicable", and required derived assets to trace to the parent's real files;
  - replaced the towel-wrap bath outfit with an abstract body and steam, with the towel kept out of the water (F1);
  - split tasks into work that proceeds now and operations that need approval;
  - fixed the root-Y formulas (pond root −0.05 m) and defined the carry socket as Duck's root at 0.90 m (center 1.05 m).
- No game code changed. No tests were added. No commit or push was made; Codex reviews and publishes.

## Commands run by Kiro and their actual output

| When | Command | Output |
| --- | --- | --- |
| Before the first draft | `python3 scripts/check-publication.py` | PASS, mode `working_files_only_no_git`, 56 inspected, 0 findings |
| After the first draft | `python3 scripts/check-publication.py` | PASS, mode `working_files_and_git_index`, 122 inspected, 0 findings (a Git repository had been set up in the meantime) |
| After the review fixes | `python3 scripts/check-publication.py` | PASS, mode `working_files_and_git_index`, 122 inspected, 0 findings |
| After the review fixes | JSON parse of `assets/manifest.json`; CSV parse of `assets/ledger.csv` | manifest valid; ledger 14 rows, all 19 columns |

The scanner is a heuristic. It does not inspect history, the remote, binary metadata, or asset rights.

## What Codex verified

- For this spec: the independent review findings above, and the earlier measurement of the publication scanner (122 inspected, PASS) and the CSV (14 rows × 19 columns). The final independent re-review passed with no remaining required changes. Codex is responsible for publishing the reviewed files.
- Codex's earlier publication review and Chrome check are recorded in `.kiro/specs/prototype-core-gameplay/progress.md`.
- After the second independent review, Codex removed the remaining blanket approval gates for reference-image methods and asset-license policy, aligned the task and design wording with existing authorization, and reordered Requirement 9 without changing its criterion numbers or content. Kiro remains the author of the spec and templates; these final editorial corrections are Codex's work.
- Before publication, Codex staged the eight new spec/template files and the two operational-document updates, then ran the publication scanner against the working files and Git index: PASS, 130 inspected, 0 findings. Both JSON files parsed, the CSV remained 14 rows × 19 columns, and the staged whitespace check passed. Game code was unchanged; tests and build were not rerun for these documentation/template edits.

## What the user decided

- Earlier, in `KIRO_HANDOFF.md`: the mandatory pipeline and the production order. Nothing new for this spec. The project's MIT license and the public repository were set up on the Codex side; Kiro did not see the user's decision record for them.

## ModelAdapter (task 2.5), partial

- Added `src/view/models.ts` (`ModelLibrary` with `load`, `parse`, `get`, socket lookup, `measureModel`, `checkBounds`) and `GameScene.useModels(lib)` in `src/view/scene.ts`. A model replaces the primitive only when one is loaded; nothing calls `useModels` yet, so the game is unchanged. A load or parse error logs a warning and leaves the primitive.
- Wired in `GameScene`: model root at `centerY - radius` (Duck) or `centerY - height / 2` (humans), facing from movement, label at `socket_label`, hat at Duck's `socket_hat` while attached, carried Duck root at Adult's `socket_carry`.
- Not wired: hat, coin, and key at `socket_hand_r` while held (the view model has no holder field), `clothed`/`bath` body variants, and models for items other than the hat. Task 2.5 stays unchecked until these are done.
- Test fixture `tests/fixtures/test_box_duck.glb` (a 0.30 m box with the four socket nodes), generated by `scripts/make-test-glb.mjs` with Node only. It is a fixture, not a final asset, and has no ledger row.
- `tests/models.test.ts` (no WebGL): parse the fixture, socket lookup, fallback on errors, manifest bounds helper, real GLB parse checks, and hat socket pose tests. See the PR #3 sync section for the manifest checks.
- Not verified: rendering of a model in a browser. The scene integration is checked only by `tsc` and the build, with no WebGL test.

## Remaining real production

1. Proceed now: the guide sheets (2.1), the service and image-generator terms surveys (2.2, 2.3), the asset license policy proposal (2.4), and the ModelAdapter with a test fixture (2.5).
2. Adopt and record reasonable provisional image methods and asset-license policy. Ask only before concrete operations outside existing authorization, such as a new account or connection, terms acceptance, payment, permissions, unapproved external upload, or a release license outside the agreed scope (task 3).
3. Stage 2: Duck → hat → bath section kit through the full pipeline, then measurements, a browser playthrough, and the style record.
4. Stage 3: Child, Adult, items, and facilities in the recorded style.
5. The Costume Contest presentation, only if the user adopts it.

## Hat socket rotation fix (PR #3)

- `GameScene.placeHat` copied only the `socket_hat` world position, so the hat did not turn with Duck. It now uses `copySocketPose` (`src/view/models.ts`), which also copies the socket world quaternion. A detached hat has its quaternion reset to identity. (Superseded by PR #6, not yet merged to main: `copySocketPose` was removed there.)
- Added regression tests in `tests/models.test.ts` (fixed angles and a fast-check property over yaw). Not verified in a browser.

## PR #3 sync with main

- PR #3 is merged with main (merge be4ee44). The placeHat rotation fix (ece9856, `copySocketPose` with its tests) is kept unchanged. (Superseded by PR #6, not yet merged to main.)
- `tests/models.test.ts` no longer expects an empty manifest: it checks measured entries (duck, hat_sauna_duck, child, adult) against their limits, and checks that `public/models/duck.glb` and `hat_sauna_duck.glb` parse with heights matching the manifest.
- Not done: connecting the real GLBs to the game (`useModels` is still not called) and browser verification.
- Review follow-up: the `placeHat` decision moved into `placeHatOnSocket` (`src/view/models.ts`) with tests for the attached and detached cases. The manifest test no longer requires specific assets to be measured. Hat, carried Duck and label placement are still not verified in a browser.

## Merge integration with the reviewed shoulder-view game (2026-11-20)

The initial status and PR #3 standalone notes above are historical snapshots. Four real assets and the normal-input route are already recorded in the asset ledger and `docs/shoulder-view-verification.md`. Codex resolved the overlapping scene implementations after the user requested PR merges: ModelLibrary now loads the runtime assets, while useModels delegates to the Crew model setters, preserving outfits, facing and carrier/socket placement. This supersedes the earlier statement that useModels is uncalled. No gameplay-core or asset changes were made.

Validation: 194 tests passed, including two new renderer-free tests for partial loading, invalid-human fallback, idempotent attachment and initial outfit selection. Production build and publication checks are recorded with the integration commit. Existing independent reviews and version-specific browser evidence are retained; this merge work did not repeat the playthrough. Non-hat final props, environment assets and animation remain unfinished.

## Hat placement unified (2026-11-20)

`copySocketPose` and `placeHatOnSocket` (`src/view/models.ts`) were unused by the game; `placeAtSocket` (`src/view/shoulder.ts`) copies socket position and rotation and is covered by tests. At this head it is only called by `placeCharacterAtSocket`, which has no callers, and `src/` contains no hat placement code, so no production call site was found. Whether the hat follows Duck at runtime is unverified, and no browser check was done. Open question for the Crew-owned shoulder-view Spec: task 4.4 in `.kiro/specs/shoulder-view/tasks.md` says the hat is wired in `GameScene.render`, but `src/` has no such code. Both functions and their tests were removed. The Req 6.5 yaw-following checks in `tests/models.test.ts` (fixed angles and a fast-check property) now call `placeAtSocket` with the fixture's `socket_hat`; `tests/shoulder.test.ts` and `tests/assets.test.ts` also cover it. The detached/no-socket reset tests were dropped because `GameScene` has no such code path (it only calls `placeAtSocket` while attached to a socket). No browser run was done. The branch was merged with main (3f57ed2) on 2026-11-21; `npm test` and `npm run build` were run after the merge, and no browser run was done for the merge either.

## Finishing batch, 2026-11-21 (Codex, local branch)

Base: `ab085bf`, branch `assets/wash-station-finish`. The user deferred real play and requested finishing, then reported poor Duck eye fidelity. Codex produced this batch; it is not Kiro implementation or independent-review evidence. Existing frozen worktrees, servers and game browsers were not changed.

- **Duck v02**: retained the original generated body, smoothed only the old eye patches, replaced irregular dark coloring with two matched smooth eye inserts. Export: 7,720 triangles, 3,866 vertices, one material, no texture, 187,588 bytes. Budget provisionally raised to 8,000 triangles to retain eye contour quality without further body decimation. The v01 GLB is archived beside its original Blender source.
- Reimported final candidate in Blender; exact body bounds and hat/label sockets match v01, all geometry is finite, and nonmanifold-edge count is zero. Inspected front, both three-quarter views, eye close-up and hat fit. Scoped binary-metadata scan found no private path/mail/token-prefix matches. Shape renders are saved under `assets/duck/blend/`; these are asset checks only.
- **Washing station**: paired reference retained as provenance; two separate single-object references produced. Both Meshy 6 Lite / texture-off / CC BY 4.0 generations completed and were downloaded, at 10 free credits each. Preview counts: stool 87,590 triangles / 43,795 vertices; basin 97,848 triangles / 48,926 vertices. The user's manual stool upload and Codex's native-file-picker basin upload succeeded; the earlier automatic-upload error did not establish the named extension's presence or the cause of failure.
- **Quality decision**: the user chose to remain on the free plan and correct the generated shapes in Blender. No paid subscription or higher-model generation was purchased. The two generated models have now been corrected and exported: stool 3,000 triangles / 55,568 bytes, basin 1,920 triangles / 36,176 bytes. Reimported multi-angle checks verify four stool legs, an open drain, the hollow basin and a solid floor. Both have one material, no textures and zero nonmanifold edges. Detailed measurements and source-to-export hashes are in their asset directories and ledger.
- The environment replacement path is ready for five stools and five basins, fitting the existing LEVEL envelopes with shared resources and primitive fallback. Both runtime URLs are now registered after the multi-view shape checks. Five pairs total 24,600 drawn triangles; the two files total 91,744 bytes. These are asset counts, not measured whole-scene draw calls or frame rate.

Earlier verification for the Duck/replacement-code commit `b4af198` (before the two washing-station exports): `npm test` **254 passed / 19 files**; `npm run build` passed with the existing large-chunk warning; source/index publication scan **PASS, 290 inspected, 0 findings** and dist scan **PASS, 13 inspected, 0 findings**. A CSV newline-only whitespace issue found by `git diff --check` was corrected afterward; no game source or model changed after those tests. Ledger checksums and local links are checked separately before the local commit.

Final washing-station verification, 2026-11-21, Codex, working tree based on `b4af198`: `npm test` **258 passed / 19 files**; `npm run build` passed with the existing large-chunk warning. Four added real-GLB checks cover production hashes/budgets/bounds, the basin's interior/floor/walls, and the stool's drain/clearance. Existing environment placement/fallback tests also pass. Source/index publication scan: **PASS, 343 inspected, 0 findings** before staging and **PASS, 382 inspected, 0 findings** including the staged files; dist: **PASS, 17 inspected, 0 findings**. All 27 completed ledger checksums match; both exported models, their license files and the shared attribution notice are present in dist. Per-asset binary metadata checks found no scoped private markers. No source or asset changed after these tests; final updates only record these results.

**Remaining:** independent review and the user's deferred in-game visual checks for this finishing batch. The remaining bath-section kit, other props and character animation are still unfinished. No normal-input playthrough, new deployment, merge, push or Devpost submission was performed by this batch. Automatic checks and asset renders do not constitute user acceptance.

## Quality-loop revision after v01 rejection (2026-11-21, Codex)

The user reported that Blender adjustments still had poor quality and requested established methods for improving fidelity. Work continued on the isolated finishing branch based on `e68ec15`; the v01 acceptance language above is historical, not the user's approval. No paid service or new generation was used.

Research considered supported subdivision/control topology, high-detail masters with separate runtime meshes, curvature-aware reduction, normal transfer and fixed-condition render comparison. Sources, evidence limitations and the applied decisions are in `reports/Blender 素材品質 改善実験.md`. The repeatable procedure is now part of the design. The new comparison script reimports exported GLBs and records hashes, cameras, lighting and five directions × four materials. Separate material QA rejected intermediate versions even when topology/count checks passed; this is asset QA, not Crew B code review.

- **Stool v02:** 4,610 triangles / 84,676 bytes; SHA-256 `1df13475185623882db1d63d99cc52f9ebff03cc40d62fb5136672a4f7515e55`. Source-sampled control sections, support loops, preserved feature edges and clean-master normals remove the earlier broad triangular seat shading and improve slot/foot contours. A fixed-lighting review exposed a remaining side-arch crease in the detailed master. Correcting the correspondence initially changed the feet, so the final correction is restricted to the side-arch shoulder with a smooth height transition. Raw data, four feet and the open drain remain verified.
- **Basin v02:** 2,816 triangles / 52,320 bytes; SHA-256 `29196b8bc4b62edec5f81a4831b183472f34f86cc2477ae1cd7653386be80111`. Uniform source scaling restores the round footprint and natural 0.452 height/diameter ratio; the old envelope had stretched it about 1.55× vertically. A detailed profile master and adaptive sample allocation preserve the rim and floor. A shape-error-only optimization introduced a shading band and was rejected. A separate material A/B selected a brighter yellow while retaining identical geometry and normal bytes.
- Runtime containment uses one scale for all axes; LEVEL collision, routes and slot coordinates are unchanged. Five pairs total 37,130 triangles and 136,996 downloaded bytes. The actual all-visible scene graph contains 59,576 triangles across every human-outfit combination, within the unchanged 60,000 limit. This is an offline geometry count, not measured GPU draw calls or FPS. The provisional kit allocation is now 37,500; later facilities need allocation/LOD work.
- [Final comparison](../../../assets/wash_station/quality/v02/index.html): 80 fixed-condition old/new images. The material reviewer directly inspected all five beauty views and representative clay/reflection/silhouette views (20 final images), checked runtime/comparison hashes, and found no major new defect. Small close-up polygonal contours and reflection-plane boundaries remain. Exact reference-image reconstruction and user acceptance are not claimed.

Validation on the selected runtime files: **259 tests / 20 files passed**; production build passed with the existing >500 kB chunk warning. The build was refreshed after final attribution text changed; GLBs and individual license files match dist byte for byte. All 31 completed ledger hashes match. Source/index preflight passed with 613 inspected / 0 findings before staging and 842 inspected / 0 findings including the staged files; dist passed with 17 inspected / 0 findings. The final PNG metadata check found and removed remaining EXIF chunks from diagnostic renders, verified unchanged image-data streams, and confirmed all 172 quality PNGs have no text/EXIF chunks. Both asset producers separately audited the Blend/GLB sources, raw preservation and external references. These are scoped checks, not an exhaustive security guarantee.

Crew B's code review, actual game-lighting/label checks, GPU measurements and the user's deferred final play remain pending. No game browser, frozen play worktree or server was operated, and no push, merge, deployment or submission was performed.

## Existing-character quality revision (2026-11-21, Codex)

The user reported that the existing models also had poor quality. Work continued on the isolated finishing branch from `2dd8148`, preserving the raw/reference files, all earlier Blender scenes and the prior runtime GLBs. No new generation, paid service, network-setting change or normal-input play was used.

The main defects were not solved by increasing polygon counts alone. Human facial/garment colors were evaluated too coarsely, the old shoulder/arm deformation made angular surfaces, and one new reduction trial mistakenly prioritized collapsing the head. That trial left only 350 triangles above Child Z=0.72h and was rejected. New source-based pose corrections exclude the head and legs; a small, verified reduction-weight influence preserves useful contours. Continuous facial/clothing fields are baked after reprojection from the detailed source. Fixed comparisons then exposed two remaining color errors: a Child fringe mask about 3 cm too high and Adult shorts masks 14–22 mm above their actual hems. Source cross-sections were measured and both masks corrected without changing geometry.

Duck v03 uses a source-measured head fit, local torso fairing, a clean body-color bake and glossy paired eyes. Fairing first removed too much of the wing's front outline, so that candidate was rejected and the whole rounded wing boundary protected. Hat v02 uses measured inner/outer sections and a fitted source-loop contour, preserving the hollow interior and restoring the source's natural height. Small felt-normal trials had little visible benefit and increased file size, so the matte version was retained.

| Selected runtime | Visible triangles | GLB bytes | Materials / embedded textures | SHA-256 prefix |
| --- | ---: | ---: | --- | --- |
| Duck v03 | 7,296 | 350,388 | 2 / 1 | `75ca48aec7a8` |
| Hat v02 | 2,064 | 38,676 | 1 / 0 | `e6362a9bdffa` |
| Child v02 | 5,600 per outfit | 724,184 | 2 / 2 in file | `e69c7427abf6` |
| Adult v02 | 5,800 per outfit | 739,012 | 2 / 2 in file | `61ce44be0c75` |

The four files total 1,852,260 bytes. Only one human outfit is drawn at a time. The actual all-visible GameScene contains **59,776 triangles** for all four clothing combinations, within the unchanged 60,000 limit. The Duck/hat pair costs 200 more triangles than before; the human visible total remains 11,400. This count is not a GPU timing or draw-call measurement.

[Comparison entry](../../../assets/quality/existing-models/index.html): 160 fixed-condition old/new images, plus seven static attachment views. Original exported geometry stays at authored metric scale. The material reviewer directly inspected the relevant face, body, silhouette, clothing and opposite-side images, rejected flawed intermediates and accepted the selected shapes/colors. Exact inspected files, hashes, rejected versions and remaining limits are in [the review](../../../assets/quality/existing-models/review.md). This is separate asset QA, not Crew B's code review or the user's visual acceptance.

The integration inspection uses the actual GLBs: the hat keeps the eyes/beak visible and leaves 24.840 mm below Duck's bottom-anchored label; Adult's static hand/carry pose is aligned with the Duck. Human shoulder widths stay within the existing bands, and nearest hand-surface vertices are about 3.30 mm (Child) and 8.02 mm (Adult) from their unchanged hand sockets. Original raw vertex/face data, finite geometry, UV-seam-welded topology and packed textures were checked. Private clean reruns of the human producer script reproduce the selected geometry and texture payloads exactly; naming differences in JSON are not claimed to be whole-file determinism.

Final hygiene found EXIF chunks in the four embedded Human PNGs. `scripts/sanitize-glb-png.py` removes those ancillary chunks while preserving every other PNG chunk and non-image buffer view, materials and transforms. The comparison JSON retains the hashes actually rendered, records the runtime hashes separately and links the byte-equivalence proof. The sanitized public GLBs were reimported and attachment images regenerated. The sanitizer is now part of the human export script, with a prohibited-chunk assertion.

Validation of the selected public GLBs: **259 tests / 20 files passed**, and the production build passed with the existing large-chunk warning. The scene-budget test was repeated alone with console output enabled to record the 59,776 count; the full suite was not repeated. New real-asset checks protect actual human shoulders/height/hand proximity, texture containment and file/material/triangle limits, while removing obsolete requirements to retain the old eye tessellation and body extrema. All 39 completed ledger hashes match. A scoped audit of four decompressed Blender scenes, four final GLBs and 347 quality PNGs found no tested private markers or remaining text/EXIF chunks in the inspected PNGs. Source preflight passed with 1,249 inspected / 0 findings before the comparison index was added; the final staged result is recorded below. Dist passed with 17 inspected / 0 findings, and all model/license files plus the shared notices match the source byte for byte. Local artifact links were checked.

Remaining limits are light faceting in close facial/hair silhouettes, small bake softness, simplified hands/feet and a matte approximation of felt. Crew B code review, actual game lighting/labels, GPU measurements and the user's deferred full-batch play remain pending. Main and other verification worktrees/servers were not changed. No push, merge, deployment or submission was performed.

Final staged publication scan: **PASS, 1,658 inspected, 0 findings**; staged whitespace check passed. The earlier scanner findings were false positives in `matrix @ vector` expressions and literal audit-marker strings; source formatting was clarified without weakening the scanner or changing the marker bytes. There are no files over 50 MB in this change. The shared comparison/record links were checked (488 local links at that check), and main remained clean at `ab085bf`.


## Production release preparation — 2026-11-21

The user requested production publication of the improved models. Codex reviewed the six canonical exports and their real game rendering, with a separate independent code/acceptance reviewer covering the unavailable Crew B route. No required review findings remain. The previous 259-test model result was reused. A discovered 168-call overview was corrected by batching fixed opaque surfaces without reducing geometry; the follow-up passed 261 tests. A subsequent temporary DoubleSide fade fix passed eight targeted tests and typecheck, and the actual-GLB budget now accounts for extra material passes. The measured overview is 109 calls / 59,506 triangles; the previously over-budget faded side view is 86 calls / 56,290 triangles. All-visible pass-aware tests remain 59,776 triangles in 12 outfit/fade configurations. Both measured scenes ran at about 60 FPS for five seconds on Apple M4/macOS 15.7.7 at 1280 × 720, DPR 1.

The Pages-base build and publication checks passed. The six GLBs total 1,989,256 bytes. No GLB was changed during the rendering optimization. See [release verification](../../../docs/model-release-verification.md) for exact scope, source baseline, review, rights checks and limits. Normal-input play remains deferred, and environment placeholders, other small assets and human animation remain unfinished. This release is a development-demo update, not completion of the final-assets spec or Devpost submission.

## Footless rubber duck correction — 2026-11-21

Following publication of `02bb877`, the user requested a footless rubber duck. Codex edited the existing Meshy-derived v03 in Blender, retaining its original reference, raw generation, Blender source and archived runtime export. Two narrow-base trials were rejected because they looked like a pedestal. The selected v04 removes the legs and feet, locally fairs the lower belly between 0.077 and 0.130 m, and closes it with a rounded yellow underside and a small flat contact patch. It preserves the head, eyes, beak, upper wing detail, original texture and exact root/attachment matrices. See the [five-view comparison](../../../assets/duck/quality/v04/index.html), [edit record](../../../assets/duck/blend/duck__v04.md) and [binary/source audit](../../../assets/duck/quality/v04/audit.json).

The selected export has **7,214 triangles, 337,204 bytes, two materials and one embedded 1024-square texture**; SHA-256 `43d385d81d6f2e1f520972db33426ddaf64b33250ca89b9f50d33a14fa17b779`. Height is 0.298510 m, horizontal extent 0.302421 m and bottom Y is zero. All 3,013 original upper-body triangles and 896 eye triangles retain exact positions/UVs. Reopened Blend data matches a fresh raw import; welded nonmanifold and degenerate counts are zero. Fourteen evidence PNGs, the embedded PNG and scoped decompressed-Blend markers passed metadata inspection. All **41** completed SHA-bearing ledger records match.

A separate material reviewer accepted the final front, side, back, three-quarter, underside, clay and hat/carry images with **zero required changes**. Root independently measured exact socket matrices and three underside ray hits at Y≈0. The new actual-GLB regression fails on archived v03 (the former central gap reaches about 0.043 m) and passes on v04. **30 targeted tests / three files** passed, including models, assets and the pass-aware all-visible scene limit. The only geometry change reduces the prior all-visible total by 82 triangles, from 59,776 to **59,694**. The Pages-base build passed with the existing large-chunk warning; the other five runtime GLBs are unchanged and the six files now total **1,976,072 bytes**.

Root inspected the canonical v04 in the actual GameScene/ModelLibrary diagnostic: hat-equipped Duck on water and Adult carrying it from the side. The rounded underside, original eye/hat placement and carry position rendered correctly; no warning/error logs were captured. This was a state-injected static display check on an isolated server, not item acquisition, checkpoints, route completion or the deferred normal-input play. No paid service, new generation or temporary network-setting change was used. Publication uses the existing authorized main/Pages workflow and full artifact comparison.

Final staged source/index scan: **PASS, 1,710 inspected, zero findings**; local dist scan: **PASS, 17 inspected, zero findings**. All model/license files and shared notices match dist byte for byte, 68 scoped local artifact links resolve, no newly staged file exceeds 50 MB, and five deployment-window tests pass. The scanner is heuristic and the separate binary audit is scoped to the markers recorded above.

## Whole-environment replacement preparation — 2026-11-21

The user requested all assets, including the background, be replaced. Work is isolated on `assets/environment-refresh`, based on the published footless-Duck revision `3456e43`. An inventory found no completed newer building/environment kit in the other worktrees: the six canonical models are current, while walls, floors, ceilings, reception/changing/sauna/outdoor fixtures, crowd and small props still use provisional geometry. These are new production tasks, not an unconnected set of finished exports waiting to be copied.

`scripts/export-environment-layout.mjs` exports the actual LEVEL data and source hashes for Blender. The current placement digest is `3bdd6e9786607fd7dfe9c86ebaae4bf44802d936d869be4d07186b581ece9726`: 26 structural walls, 36 fixtures, 29 decor placements, six crowd bands and 14 zones, plus the ceilings, NarrowHole lid/lintel, locked door, loose items and water/background treatment. Collision and gameplay source files are unchanged.

The view-layer connection is prepared for a world-space environment with four independent visibility groups (`environment_static`, `environment_upper`, `environment_ceiling`, `sauna_door`), separately loaded small props and washing-station distance LODs. A rejected/missing world preserves the existing scene. A valid world waits for the complete washing LOD set before replacing the former static group; water, labels and gameplay items remain separate. Candidate URLs are deliberately not registered for production loading. Independent code review found no required issues in the initial connection; its 31 targeted tests across six files and typecheck passed. These tests use fixtures, not acceptance of unfinished environment artwork.

The new [panoramic mural](../../../assets/sento_mural/ref/README.md) is original 2D OpenAI-generated artwork with a recorded prompt, checksum and project-output rights. It is not an Image-to-3D result. Source-derived washing LODs and posed Adult-derived NPCs are being inspected separately; original six runtime GLBs, raw generations and reference images remain unchanged. Material QA rejected using far LOD near the camera: the revised selector keeps all objects through 4.5 m at high or medium detail, and reserves far for greater distances or Overview. High is limited to two instances per kind; there is no medium quota. The conservative five-pair maximum is now 22,340 triangles. The scene limit remains 60,000; new background geometry must fit the remaining budget.

The user chose a free workflow. The current Meshy free-plan documentation says ten model downloads per month; available credits do not establish the number of remaining downloads. The service was inspected, but no new 3D generation, paid plan or account/network change was made. Because the previously confirmed method requires image → Image-to-3D → Blender for every final model, the proposed direct Blender authoring of architecture and small props is awaiting a specific method decision. No direct-authored final environment is claimed, and these preparations do not complete tasks 6 or 8. The existing production release is unchanged. Real-asset placement/shape review, whole-scene budget and game-lighting checks, final build/publication and the separately deferred normal-input play remain outstanding.

Preparation outcome: four accepted washing LOD exports and three Adult-derived NPC exports now have local `public/models/` copies, individual CC BY 4.0 licenses, manifest measurements and inherited source/own Blend/final ledger rows. None is registered for production loading yet. Independent material QA accepted medium washing detail through 4.5 m and far beyond that distance or in Overview; it rejected the earlier near-camera far assignment. The corrected distance-selection code passed its separate review and five targeted tests. Original high-detail assets are unchanged.

NPC QA accepted the seated 1,800-triangle model and the corrected compact staff/standing-bather models (1,600 triangles each). The latter keep natural 1.6 m height with local shoulder/arm posing and uniform scaling, fitting their old footprint boxes at approximately 0.556 × 0.325 m. A rejected small-scale standing trial would have reduced Adult to Child height. The seated model fits the five longer crowd bands at uniform 0.90 scale and quarter-turn with a 0.405 m bench; the short band uses the compact standing model. These are measured placement preflights, not actual-scene placement acceptance. Maximum per-foot differences from the root bottom are 0.172 mm for staff and 1.631 mm for the compact bather. Staff's earlier green jaw appearance was isolated to indirect shirt bounce in the diagnostic renderer, not a facial texture split; direct-lighting and unlit comparisons support this diagnosis. Current candidate hashes, source preservation and scoped binary hygiene are recorded under `assets/sento_npcs/quality/`.

The new [environment art-direction image](../../../assets/sento_environment/ref/README.md) sets cream/teal ceramic, cedar and rounded readable forms; it is not a game screenshot or a replacement map. The existing eight water boxes also have a shared view-only material update with subtle world-space ripples and restrained edge contrast, plus a pale blue-gray color-clear background. Geometry, opacity, depth handling and gameplay state remain unchanged. Water code received independent review with no required code findings and five targeted tests/typecheck passed. Actual GPU shader compilation, water-edge readability and the joined channel seam remain final-display checks; source-level shader tests are not GPU evidence.

The preparation's full automated baseline passed **269 tests / 23 files** before the water-only addition. The later affected water/scene tests and final TypeScript/production build passed; the existing large-chunk warning remains. All **71** completed SHA-bearing ledger rows match. No normal-input play, new production publication or submission is claimed by this local preparation.

Final local source/index preflight passed with **1,818 inspected / zero findings**, then **1,926 inspected / zero findings** with the new files staged; the final local dist scan passed with **31 inspected / zero findings**. All 13 model files and their individual licenses match dist byte for byte. The six previously published canonical GLB hashes remain unchanged, and no new asset file exceeds 50 MiB. The scanner does not substitute for the separate rights/source/binary audits. Main and the published release remain at `3456e43`; this work is a local preparation checkpoint until the architecture/small-prop method decision and actual environment production are complete.


## Whole-environment release candidate, 2026-11-21

This supersedes the earlier method-decision wait and unregistered-candidate
notes. The user approved direct creation and requested free public sources.
Kenney, Poly Haven and Quaternius source files were actually inspected and used;
unmatched architecture, soap and towels were authored in Blender. Original
source files and license records are preserved. No subscription was purchased.

All 18 runtime models are connected. The source/integration revision is
`4ec94c28`, followed by the actual-browser finding's reflection-light correction
in `3cdc0b38`. The six original runtime GLBs, including footless Duck, are
unchanged. World coverage is 111 original placements plus five additions, with
zero exported-triangle intrusion into 11 checked openings.

Full integration: 276 tests / 26 files passed. The subsequent reflection-light
and connection guard passed 19 affected tests, typecheck and Pages-base build.
The 59,590-point camera sample and outfit/fade/restore cases peak at 59,920
submitted triangles; total registered GLB download is 8,746,400 bytes. Final
static browser scenes use the actual game rendering and observed about 60 FPS
at 1280 × 720 / DPR 1 on Apple M4, 32 GiB. The final overview uses 90 calls and
39,964 triangles. No warning/error logs were captured. These are sampled rAF
observations, not every-device performance guarantees.

Independent source, material and code reviews have no required findings left.
125 completed SHA-bearing ledger rows match. The prepared final publication
uses the existing authorized Pages path, public commit identity and deadline
checks; see [the complete release record](../../../docs/environment-release-verification.md)
for evidence and authoritative production version/workflow links. Normal-input
play, animation and competition submission remain separate and unclaimed.

## Mount Fuji bath-wall inspection (2026-11-21)

The requested Fuji painting uses the existing original panoramic artwork above
the indoor bath. Environment v03 corrects four inward-facing U values so the
picture matches the original orientation. All geometry, image bytes and other
GLB data remain identical to the independent-NPC v02. Actual GLB reimport views,
six relevant asset/visibility tests, three producer regressions and the Pages
build passed; independent review has no required findings. See the
[mural record](../../../assets/sento_mural/README.md). Main/production integration
remains held for the concurrent growth/exit work; normal-input bath viewing and
game lighting are included in the single combined final verification.

## Tattooed visitor appearance (2026-11-22)

The user-requested Japanese-inspired tattooed adult uses the independent CC0
standing visitor with original generated koi/wave/peony art. Its back/chest/arm
projection was revised after actual-export review caught stretched stripes,
neck fragments and a far-LOD flower cutoff. The accepted near/far retain exact
source triangle positions and normals, native face pixels and shared 1024² art.
The new appearance uses existing slot2; other visitors and the corrected Fuji
mural are preserved. See [production evidence](../../../assets/sento_visitors/tattoo/README.md).
Thirteen relevant tests and Pages-base build pass; four producer regressions
and independent review have no required findings. No normal-input play or
production change is claimed. The concurrent growth/exit architecture must be
retained when these asset changes are integrated into the final fixed batch.

## Bath daylight feedback correction — 2026-11-23

After the user reported that published `59c3e42` felt dark, Codex implemented
`48e8b61`: brighter warm room bounce, a soft emitting window and gentler ceiling
lights, with ACES exposure unchanged. The user authorized temporary Codex
implementation and production publication. There are no new third-party assets,
dependencies, rights changes or new Kiro execution claims.

411 tests, the Pages-base build and publication scans pass. Independent code
and saved-image reviews found no required changes. The fixed-version scoped
visual check covered Duck, window/water/tiles, human skin/white towel and the
changing room; it did not repeat the earlier full route. See
[the verification record](../../../docs/bath-realism-verification.md) for exact
scope, the added LTC bundle cost and remaining phone/GPU limitations. Production
completion still requires workflow success and comparison with its artifact.

## PR #5 merge with main

The PR #5 branch (web/unify-hat-placement) was merged with main and the conflict in tests/models.test.ts was resolved. Only automated checks ran (npm test, npm run build, check-publication.py on the repo and on dist). No browser check was performed.

## NPC neck proportions — 2026-12-01

After the user reported thick human necks, Codex narrowed the four affected
background adults and their matching far-distance meshes from ceramic release
`39b55e0`. A local smooth deformation reduces the neck-center width by about
one third, preserves jaw/face-front and shoulder boundaries, and transforms
the detailed normals with the local inverse transpose. The existing playable
child/adult meshes remain unchanged. Seven embedded NPCs in the environment
receive the same correction; exact-payload audits preserve all architecture,
textures, UVs, topology, materials and node transforms.

The [model record and before/after comparisons](../../../assets/human-neck/README.md)
include eight editable packed Blender sources, fixed-view renders, source/output
hashes and preservation evidence. Independent model/code review found no
required issues. Relevant automated checks passed: 71 tests across eight files,
production build and publication preflight. This is a local implementation and
offline model verification, not normal-input play, user appearance acceptance,
new Kiro execution, production publication or a new full-route result. The
existing final-play owner should include NPC appearance and near/far transitions
in the combined final verification.
