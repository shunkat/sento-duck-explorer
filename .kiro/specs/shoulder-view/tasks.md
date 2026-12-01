# Implementation Plan: Shoulder View

Created 2026-11-20 by the Crew implementer (Kiro Crew worker) directly from the user's request relayed by the Conductor. Status words: `[ ]` open, `[x]` done and tested. Codex completed the version-specific normal-input checks recorded in 5.2 and `docs/shoulder-view-verification.md`.

- [x] 1. Pure camera math in `src/view/shoulder.ts`
  - [x] 1.1 Yaw helpers, `cameraRelativeMove`, `yawFromDirection` — Req 3.1, 3.3
  - [x] 1.2 `CAMERA_PROFILE`, `clipSegment`, `shoulderPose` with obstacle clip, ceiling and hole-lid clamp — Req 1.1, 1.2, 4.1, 4.2
    - Added a third clip (character → eye) so the line of sight stays clear; found by the sampled test at a sauna crowd gap.
  - [x] 1.3 `FacingTracker` (view-only facing, carried Duck follows Adult, jumps over 0.5 m per frame ignored) — Req 3.4
  - [x] 1.4 Tests in `tests/shoulder.test.ts` (9 tests)
- [x] 2. Camera and input wiring
  - [x] 2.1 `FollowCamera`: yaw, orbit, align on switch, blend 0.4 s; Overview unchanged — Req 1.3, 2.1, 5.1
  - [x] 2.2 `KeyboardState.orbit()` for held J / L; mouse drag in `main.ts` — Req 2.1, 2.2, 2.3
  - [x] 2.3 `main.ts`: rotate move input by yaw before `advance` — Req 3.1, 3.2
  - [x] 2.4 Old camera tests moved to the new profiles (`tests/view.test.ts`, `tests/labels.test.ts`); HUD key help updated
- [x] 3. Display (no WebGL test; checked by build and the browser screenshots in 5.2)
  - [x] 3.1 2.6 m walls, indoor ceilings, NarrowHole lid and lintel; Overview cutaway — Req 4.3
  - [x] 3.2 Characters turned to Facing; front marker on human primitives; beak at +Z; carried Duck 0.3 m in front of Adult — Req 1.4, 4.4
  - [x] 3.3 Zone and fixture labels depth-tested — Req 7.2
- [x] 4. Model entry point (normal-input results in 5.2)
  - [x] 4.1 `CHARACTER_MODEL_URLS` (`src/view/modelEntry.ts`), `GameScene.setCharacterModel`, lazy `GLTFLoader` in `main.ts` with fallback and warning — Req 6.1–6.4
  - [x] 4.2 `modelRotationY` tested against the +Z front. The root offset (`centerY − radius` / `centerY − height / 2`) lives in `setCharacterModel` and is not unit-tested (needs WebGL).
  - [x] 4.3 Load a real GLB in the browser: Duck rendered and moved during Codex's held-key smoke check. Human textures and route validation are recorded in 10.4/5.2.
  - [x] 4.4 Hat at `socket_hat` with world position and rotation (`placeAtSocket`, wired in `GameScene.render`); test in `tests/shoulder.test.ts` — Req 6.5
  - [x] 4.5 Concrete model connection plan and PR #3 unification steps in `design.md`; CC BY 4.0 credit need recorded — Req 6.6
  - [x] 4.6 Duck registered with CC BY 4.0 credit; live shoulder-view rendering and movement checked by Codex
- [x] 6. Review fixes (verifier B, `e1cf59c`)
  - [x] 6.1 F-1: camera eases behind the moving character; orbit hold 1 s; tests in `tests/shoulder.test.ts` — Req 1.5
  - [x] 6.2 D-2: Child and Adult look point lowered so the body is in frame
  - [x] 6.3 D-3: key-help panel moved to the bottom right (the over-right-shoulder view puts the character left of center)
  - [x] 6.4 F-2: checked, no change. `#hud` has `pointer-events: none`, inherited by every panel, so a drag that starts over the HUD reaches the canvas. Not tested with a real drag.
- [x] 7. Codex review fix: blended camera poses ignored walls and the ceiling (`camera.ts` lerped toward the final pose)
  - [x] 7.1 Fixed in code: switch blend goes through `safeEye` every frame; C cuts instead of blending. Regression tests through `FollowCamera.update` (4 switches across walls/hole/pond, C return; 30–40 frames each) fail on the old code and pass now. Independently rechecked by Codex; Kiro B's final verification was interrupted and is not counted as completed.
- [x] 8. Review round 3 (B's N-1 and the Conductor's list)
  - [x] 8.1 N-1: input yaw latched while move keys are held; tests with held D, held A, W then W+D over 600 frames, latch release — Req 1.6
  - [x] 8.2 Camera yaw, latch and facing reset on checkpoint load and new game (`CHECKPOINT_VIEW_YAW`) — Req 1.7
  - [x] 8.3 D-1: start view toward the NarrowHole; near-lens fade of other characters; tests — Req 7.4
  - [x] 8.4 D-4: label declutter by priority; tests — Req 7.3
  - [x] 8.5 Sauna door view (Child unlocking) checked by test, locked and unlocked
  - [x] 8.6 PR #3 `measured === null` test noted in the integration plan (step 7)
  - [x] 8.7 Duck and hat GLBs connected after merging `origin/main` `09cdfe9` (hashes confirmed by the Conductor); `tests/assets.test.ts` checks hash, size, Duck bounds and sockets, hat on socket with rotation and scale
- [x] 9. Review round 4 (B's `.local/shoulder-review3.md`)
  - [x] 9.1 N-4: orbit steers a walk; test — Req 1.6
  - [x] 9.2 N-6: body between camera and controlled character fades (`bodyOpacity`); test at the Child start — Req 7.4
  - [x] 9.3 N-5: declutter moves labels instead of hiding them; route rooms ranked up; overview names not cut by walls; tests — Req 7.3
  - [x] 9.4 Browser with held keys: hat on shelf → Child → Duck → carried; Codex, `a72b765`
- [x] 11. Item labels vs small models (Kiro, after the normal-input run)
  - [x] 11.1 `itemLabelShown`: held/worn item labels hidden in the shoulder view; overview keeps them — Req 7.5
  - [x] 11.2 Item labels bottom-anchored at `ITEM_LABEL_Y` 0.25 m, above the hat model top — Req 7.5
  - [x] 11.3 Tests in `tests/assets.test.ts` (fail on the previous labels/scene code)
  - [ ] 11.4 Browser check of held/equipped hat and key without labels: Codex
    - Follow-up on `5a7866f`: equipped hat and carried Duck/hat observed in shoulder views. Held-hat mesh was obscured by wall/HUD; held-hat/key label checks remain incomplete. Full interaction route cleared.
- [x] 12. Towel display (simpler controls, Kiro Crew)
  - [x] 12.1 Provisional towel mesh per human as a child of the character group; `towelPose` from head top (model bounds) or `socket_hand_r` — Req 7.6
  - [x] 12.2 Locker sign says E; key help and README updated
  - [x] 12.3 Browser check of the towel on head / hand with the models: Codex, fixed `5a7866f`. Both hand towels connected to hands; Child head/hand toggle, clothed Adult head towel, carried Duck/hat with Adult head towel, and `paidReturned` towel restore observed. See `docs/shoulder-view-verification.md`.
- [x] 5. Verification
  - [x] 5.1 Kiro round 4: 116 tests passed. Codex human-connection follow-up: 122 tests passed, `npm run build` passed; publication checks on source/index and `dist` passed. These are not full-route gameplay results.
  - [x] 5.2 Browser: full route, human textures/outfits, narrow hole, sauna, held/equipped/carried hat, pond, six failure conditions and four restores passed on `a72b765`. F3 and subsequent ordinary walking passed after the input-only change `461ca315`. Overview assisted positioning; see `docs/shoulder-view-verification.md` for exact scope.
  - [x] 5.3 Pointed `prototype-core-gameplay/design.md` camera line to this spec
- Asset production is recorded in the final-assets pipeline; merging PR #3 remains outside this branch. Codex performed the held-key playthrough recorded in 5.2.

## Codex integration assistance after the Crew network interruption

A/B stopped editing after repeated network errors, preserving `72bdbe8` and A's `humanModel.ts`/clothing-view changes. Codex retained those changes and completed the following small connection work. Kiro remains the author of the camera, input, scene and game implementation; these follow-up changes are attributed to Codex.

- [x] 10.1 Register the actual Child/Adult GLBs with their CC BY 4.0 sidecars; keep `head_shared` optional because each outfit includes its own head
- [x] 10.2 Select exactly one outfit before first draw and on ClothingState changes; retain primitives if validation/load fails
- [x] 10.3 Put held items on human hand sockets, and Duck's bottom on Adult's `socket_carry` with its world position and rotation; preserve core ownership and positions
- [x] 10.4 Actual human textures, clothing changes and hand/hat/carry attachments visually checked in the normal-input run (`a72b765`)
- [x] 10.5 Two Codex reviewers independently checked the connection diff and asset-registration tests, with no required findings. This is separate from the interrupted Kiro B verification

## Known limitations

- Human meshes are static. Shared skeleton and walking/carry/wiping animation are not implemented.
- Environment geometry and small props other than the sauna hat remain primitives.
- PR #3 merge integration unifies ModelLibrary with the existing model setters. Facing, outfit selection and socket placement retain the Crew paths; the loader integration is checked automatically, without repeating the recorded playthrough.
- Full normal-input results and version boundaries are recorded in `docs/shoulder-view-verification.md`.
- Earlier label, input-yaw feedback and camera clipping issues were fixed in review rounds 3/4; confirm their user-visible behavior in the full playthrough.

## Independent review fixes after integrated-model smoke

- Codex independently found that an already opaque material could ignore a later fade because its OPAQUE shader was retained. The transparent/opaque transition now requests shader recompilation; material-version and label-exclusion regressions cover it.
- Off-axis label scale used Euclidean distance instead of projection depth, causing actual sprites to exceed their declutter bounds. Rendering now uses camera-forward depth and rejects labels behind/outside the camera planes. Projection regressions cover the off-axis case.
- Updated the stale incoming-Duck and held-hat descriptions to the actual four-asset connection.
- Earlier `4bbc76d` observations (F1/R, human bath display and narrow-hole shoulder inspection) remain partial-version evidence; later route and recovery results are recorded separately in 5.2.
- Carried-Duck camera focus now uses the actual positioned model center and elevation; checkpoint resets discard the previous camera pose before the first frame. Equipped fallback hats also follow the actual Duck group if its GLB is missing.
- Both independent Codex reviewers reran their concrete reproductions after the fixes and reported no remaining required findings. Their checks are code/math checks, separate from live gameplay.
- Before the input follow-up, 127 tests and the build passed. The final automated count is 136; the normal-input evidence and version boundaries are recorded below.

## Final input follow-up

`461ca315` accepts Shift modifiers on movement events as well as independent ShiftLeft/ShiftRight events and clears that fallback on release/focus loss/detach. Actual CUA Shift+D produced F3; R restored start; a subsequent ordinary walk crossed the same soap without F3. Final automated count: **136 passed**, with production build and publication checks passing. The full route and other failure/recovery cases were observed on `a72b765`; the input follow-up is recorded separately.


## Persistent minimap — 2026-11-22

- [x] Always-visible north-up map and expanded native dialog, authored by Kiro Crew; LEVEL geometry, current position/facing, remaining milk and door state.
- [x] Codex integration: C opens the map without changing the shoulder camera; open/close boundaries clear held/pending input and mouse capture, pause the fixed-step loop and discard elapsed time; responsive HUD/CSS and current Japanese/English instructions.
- [x] Independent implementation review: no Required finding; narrow-screen safe-area advisory applied.
- [x] Integrated automatic checks: 278 cases across 30 files accounted for after the targeted HUD expectation correction; TypeScript/production build passed. See `docs/minimap-verification.md`.
- [x] One final normal-input verification slot for the whole minimap batch on `89f6d18`: map open/close, input pause/resume, compact/fullscreen portrait/landscape layouts, milk/door state and one Duck → Child → Adult → street CLEAR route passed. Evidence and scope limits: `docs/minimap-verification.md`.
- [ ] Publish the checked revision through the existing main/Pages workflow.

The separate outdoor-bath WIP is not included in this branch. Its unfinished bathing logic and verification remain recorded on that branch; this map change does not mark them complete. This feature changes no assets or licensing and does not claim hackathon submission or category acceptance.

## Control usability and phone support — 2026-11-22 (Kiro implementation)
- [x] Manual-only camera yaw, bounded pitch, recenter; WASD and stick map against the current yaw (no latch, no automatic follow).
- [x] E restricted to milk / drying / clothing / high door; explicit T and menu towel toggle; shared target for hint, outline, prompt and action; high handle line check.
- [x] World target text with depth testing, compact HUD fallback, full-rectangle viewport check, door-side placement; help off removes it immediately.
- [x] PC look: optional Pointer Lock, right-drag, J/L, sensitivity, invert-Y, drag-only, Escape pause.
- [x] Touch: stick, independent look, contextual action, recenter, tap-toggled run, human action menu; pointer-owned release; inputs cleared on every modal, hide, blur, rotation, outcome, restart.
- [x] Restart buttons (game over / clear), pause overlay with 「続ける」, WebGL context-loss pause and explanation.
- [x] Pixel ratio caps (2 / 1.5 / 1.25) with a 軽量描画 setting; model load progress and failure line.
- [x] Automatic tests: `tests/touch.test.ts`, `look.test.ts`, `lifecycle.test.ts`, `target.test.ts`, `touch-ui.test.ts` plus updated camera, E, HUD and input tests.
- [x] The designated supervisor completed one combined normal-input clear on `2ac57ea` and the Esc-only follow-up on `9697b71`; see `docs/controls-verification.md` for version boundaries and the Codex-authored, user-approved Esc repair.
- [ ] Real-device checks (iPhone Safari, Android Chrome) remain unverified. Chrome touch-UI emulation is not physical multitouch; the frame-rate target (about 30 fps) is unmeasured.
- Deferred: persistent save, key rebinding, gamepad, PWA/offline, auto-centering.

## Mobile camera framing — 2026-11-23 (user-approved Codex implementation)
- [x] Separate centered mobile profiles; distance and aspect-aware FOV for duck, child and adult.
- [x] Coarse startup, late touch and actual canvas resize integration, preserving manual yaw/pitch and growth blending.
- [x] Safe wall contraction, eased recovery and temporary active-body opacity with full restoration; rings remain opaque.
- [x] Regression coverage for production model bounds, projection consumers, entry-point mode changes, safety and desktop invariance.
- [x] Integrated `f62bb5b`: 391 game tests in 43 files, TypeScript/build and publication checks passed; same independent B reported no required findings.
- [x] Designated supervisor completed one normal-input CLEAR route, F1/F8 recovery and four-size camera checks on `f62bb5b`. Compression and device limits remain recorded in `docs/mobile-camera-verification.md`.
- Publication uses the existing main/Pages workflow; the deployed revision is identified by its run and `version.json`.
- [ ] Physical iPhone Safari/Android Chrome multitouch and performance remain unverified.

### Touch-look direction follow-up
- [x] Reverse touch yaw/pitch by default as requested; keep invert-Y as a vertical override. Update existing touch-owner/delta regressions and player instructions.
- [x] Fixed `35f3bf7`: 52 focused tests, TypeScript/build and publication checks passed; same B reported no required findings. The designated supervisor confirmed touch directions, invert-Y, re-drag, stick and PC mouse locally. The completed `f62bb5b` route retains its original revision and was not replayed. See `docs/mobile-camera-verification.md`.

## Welcoming startup — 2026-12-01 (Codex)

- [x] Inline duck/ripple/steam loading screen, real progress, reduced-motion and responsive styles; separate lightweight bootstrap.
- [x] Keep startup inputs/time paused until the first draw; preserve model fallback, optional slow-load start, retry and lifecycle recovery.
- [x] Independent review and fix: only release loader-owned inertness; preserve map/touch blocking after blur/context loss. Re-review found no remaining required findings.
- [x] Codex automated verification at 18:47 JST, branch `feat/startup-loading`, base `39b55e0` plus this batch: `npm test` passed **455 tests / 47 files**; `npm run build` (TypeScript + Vite) passed. Main bundle size warning remains. New entry-point coverage includes pending/zero models, early input, first draw, model presentation/loader errors, slow-load start, blur/context loss and startup/render retry. Tests use DOM/renderer stubs, not a live browser.
- [x] Publication heuristic after the changes: source/index **3,132 inspected, zero findings**; `dist` **54 inspected, zero findings**; `git diff --check` passed. This does not certify remote history, binary metadata or asset rights.
- [x] User-authorized Codex live verification on 2026-12-01: initial artwork before the game chunk, real model progress, input blocking, first-scene handoff, slow-load early start, blur/resume and simulated game-chunk failure/retry. Chrome responsive emulation covered 390×844, 844×390 and 568×320; reduced-motion emulation stopped the artwork. These checks used `5864fef`, with the short-landscape action-button fix rechecked on `253470c`. Emulation is not physical-device or safe-area hardware verification.
- [x] Preserve the concurrent exploration-route and NPC-neck release by merging main `6f88f13` into fixed candidate `33260317043f97873a18aed35db991e63829ba36`. The independent reviewer checked the two overlapping integration files and reported no required findings. The integrated suite passed **465 tests / 49 files**, and the TypeScript/Pages-base build passed at 19:15 JST. The existing bundle-size warning remains.
- [x] One complete normal-input route on fixed `3326031`, completed by Codex at 19:22 JST in a separate Chrome for Testing window: slow-load screen counted **19** models, optional early start continued loading in the background, Duck explored the water hole and pool, Child requested escort and crossed the sauna gaps, Adult collected the garden key, dressed, put on shoes and reached **CLEAR**. Settings recovery at the third-bottle checkpoint, map open/close and keyboard movement/E input also passed. No state injection or direct game-function calls were used. The earlier `253470c` route was interrupted at one bottle by a browser-window connection failure and is not counted as a complete route. Source, models, dependencies, HEAD, build and server stayed fixed during the integrated play; control was released after CLEAR.
- [x] Main integration and release preparation completed. The user explicitly authorized production publication after successful live verification. The existing [Pages workflow](https://github.com/shunkat/sento-duck-explorer/actions/workflows/pages.yml) and live `version.json` identify publication outcome and revision; this record does not claim Devpost submission. Existing Kiro authorship and asset licenses are unchanged; this startup work is attributed to Codex.
- [ ] Physical iPhone/Android multitouch, hardware safe areas and device performance remain unmeasured. These are separate from the completed desktop route and responsive-emulation checks.

### Model-complete entry and duck play (Kiro Crew)

- [x] Crew Conductor (Codex) implemented this follow-up from `634c524`. Keep pending models behind the loader, report settled failures, and enter after the first successful draw.
- [x] Keep context recovery and reload reachable during startup and preserve the post-entry recovery flow.
- [x] Add native duck-button activation, fixed splash artwork, a separate caption/count, reduced-motion feedback and terminal cleanup.
- [x] Crew Conductor (Codex) ran the full automated suite: 470 tests in 49 files passed. The Pages-base production build passed, including TypeScript. Vite reported its existing chunk-size warning. The entry-point tests use DOM and WebGL stubs.
- [x] Independent Codex loading review of fixed `197f3feeb7e60f248302872c2c6bb86347322617`: no required findings. The reviewer did not duplicate the full automated suite or live play.
- [x] Designated Codex supervisor completed the combined normal-input verification on that fixed revision on 2026-12-01, ending at 20:04 JST in Safari. A test server delayed the game chunk and all 19 GLBs: the inline artwork appeared first, model progress continued through a long wait, and the game stayed blocked until all models settled and the first 3D scene appeared. Click, native Enter and Space activated the duck once each, with changing captions/counts and visible splash artwork. Repeated activation, movement during loading and a held Space across completion did not bypass startup. Focus recovery resumed the game correctly.
- [x] One normal-input route on the same fixed revision reached CLEAR: Duck water route, Child growth and escort, sauna gaps, Adult growth, garden key, clothing, shoes and exit. The same verification slot covered F5 failure and R recovery, map open/close and the settings recovery at the third-bottle checkpoint. No state injection or direct game-function calls were used. Source, models, dependencies, HEAD, build and server stayed fixed during play.
- [x] Local failure/recovery check: a simulated game-chunk HTTP 503 displayed the terminal error and disabled duck button; the visible reload button recovered to the fully modeled 3D scene. Native Safari window resizing covered approximately 574×320 and 574×844 CSS content areas, including long-wait text, progress, duck activation and the reachable reload button. No clipping was observed. These are desktop window checks, not phone emulation.
- [ ] Exact 390×844 / 568×320, native touch and reduced-motion live checks were not repeated for this follow-up: the browser access host was unavailable and the native Safari window had a minimum width. Earlier responsive/reduced-motion observations retain their original revisions; this follow-up's reduced-motion behavior was checked by automated tests and independent code review. Physical-device, safe-area and performance limits remain unchanged.
- [x] Live control was released before recording these results. Only this verification record changes after the fixed gameplay revision; runtime code, assets, dependencies and build settings remain identical for publication. The user's existing authorization covers production publication after verification through the established main/Pages workflow; it does not constitute hackathon submission.
