# Implementation Plan

Scope: placeholder-model prototype only. Completing these tasks does not complete the final models; the mandatory "image → Image to 3D → Blender adjustment → game integration" pipeline is a later spec. No deployment, publishing, or paid services in this plan.

Created directly by the main Kiro agent on 2026-11-20 after the built-in spec sub-agent failed twice (per `.kiro/steering/project-autonomy.md`).

- [x] 1. Set up the project
  - Create `package.json`, `tsconfig.json` (strict), `vite.config.ts`, `index.html`, `.gitignore`
  - Dependencies: `three`, dev: `typescript`, `vite`, `vitest`, `fast-check`, `@types/three`
  - Scripts: `dev`, `build` (`tsc --noEmit && vite build`), `test` (`vitest --run`)
  - _Requirements: 9.7_

- [x] 2. Core types, geometry, and level data
  - [x] 2.1 Write `src/core/types.ts` with `GameState`, `ItemState`, `Owner`, `InputFrame`, `GameEvent`, `ViolationId`, `CheckpointId`
    - `carriedBy: "adult" | null`; `dialog` limited to the two allowlisted transfers
    - _Requirements: 3.10, 5.1, 5.9_
  - [x] 2.2 Write `src/sim/geometry.ts` and `src/sim/collision.ts` (circle vs. AABB on the XZ plane)
    - _Requirements: 2.1–2.4_
  - [x] 2.3 Write `src/level/layout.ts` with zones, walls, doors, `PAIR_DOORS`, nodes, NPC boxes, soap, spawn and checkpoint markers in meters
    - NarrowHole 0.40 m, CrowdGaps 0.60 m ×3, doors 1.20 m; pond with two rocks
    - _Requirements: 2.1–2.4, 8.3, 9.2–9.4_
  - [x] 2.4 Write `src/sim/zones.ts` (zone lookup) and `src/core/initialState.ts`
    - _Requirements: 3.1_
  - [x]* 2.5 Unit tests for collision against the NarrowHole and CrowdGaps per character size
    - **Property 5: Size gates passage**
    - **Validates: Requirements 2.1–2.4, 9.3, 9.4**

- [x] 3. Tick pipeline and actions
  - [x] 3.1 Write `src/core/tick.ts` with the 7 stages; a switch tick returns after the switch stage
    - _Requirements: 1.2, 1.3, 1.5, 1.7, 10.2_
  - [x] 3.2 Write `src/core/actions.ts`: coin pickup, give via `TRANSFER_ALLOWLIST` with dialog confirm/cancel, pay, unlock, hat pickup, Equip Hat, Adult-only pick up / put down / place in pond, dry, dress/undress
    - _Requirements: 3.2–3.11, 4.3–4.7, 5.2, 5.8, 5.9, 6.4, 6.6, 6.8_
  - [x] 3.3 Write `src/core/pair.ts`: pair-door crossing, join radius 3.0 m, companion entry checks and blocking prompts
    - _Requirements: 4.9–4.12_
  - [x] 3.4 Write `src/sim/movement.ts` and `src/sim/pond.ts`; pond physics only when `duck.inPond && active === "duck"`
    - _Requirements: 2.5, 2.6, 8.1–8.5_
  - [x] 3.5 Write `src/core/rules.ts`: wet rules, F1–F7 detection, clear detection, game-over priority
    - _Requirements: 6.3, 6.5, 7.1–7.9, 3.13–3.15_
  - [x] 3.6 Write `src/core/invariants.ts` (`checkInvariants`)
    - _Requirements: 5.1, 5.10, 10.3–10.5_
  - [x]* 3.7 Unit tests for each action, each F1–F7 trigger and non-trigger, pair-door blocking, and switch tick vs. next tick in the pond
    - _Requirements: 1.7, 1.8, 4.1–4.12, 7.1–7.8_

- [x] 4. Checkpoints and restart
  - [x] 4.1 Write `src/core/checkpoints.ts`: snapshot, restore, triggers for `start`, `paidReturned`, `hatEquipped`, `duckInPond` (end of placement tick, both humans in `pond_entrance`), safe spawn normalization
    - _Requirements: 5.4, 6.9, 10.3–10.8_
  - [x]* 4.2 Unit tests: each checkpoint's trigger and restore; idle tick after restore does not game over
    - _Requirements: 10.7, 10.8_

- [x] 5. Scripted full-route test
  - [x] 5.1 Write `tests/route.test.ts`: input script from start to `cleared` through all 10 steps, asserting state after each step, including pair doors to reception and to the pond
    - _Requirements: 3.1–3.15, 4.1–4.12, 8.3, 9.7_
  - [x] 5.2 Fix logic or layout until the route test passes

- [x] 6. Checkpoint: run `npx vitest --run` and `npx tsc --noEmit`; fix failures

- [x] 7. Property-based tests (fast-check, ≥100 runs each)
  - [x]* 7.1 Random input sequence generator biased toward interaction points; reuse route prefixes to reach later stages
    - Done in `tests/helpers/props.ts` (reachable stages built from the scripted route, held-direction frame generator) and `tests/properties.test.ts` (one test per property, `numRuns` 100 or more; Properties 2, 4, 6, 8, 17, 19 have extra sub-tests). Property 5 stays in `tests/level.test.ts` and Property 15 in `tests/view.test.ts`. No defect in `src/` was found by these properties. Properties 9, 10, 13, 14 and the negative case of 8 start from states built by editing a reachable state (for example a wet human, or Duck already in the goal), because random play does not reach them reliably.
  - [x]* 7.2 **Property 1: Item uniqueness and invariants hold** — **Validates: Requirements 5.1, 5.3, 10.3–10.5**
  - [x]* 7.3 **Property 2: Switching rotates and preserves state** — **Validates: Requirements 1.2, 1.6, 1.7, 5.5, 10.1**
  - [x]* 7.4 **Property 3: Switching is blocked during dialogs and game over** — **Validates: Requirements 1.5**
  - [x]* 7.5 **Property 4: Inactive characters stay still** — **Validates: Requirements 1.3, 1.8, 8.5**
  - [x]* 7.6 **Property 6: Carried Duck follows the allowed human carrier** — **Validates: Requirements 2.5, 2.6, 3.10**
  - [x]* 7.7 **Property 7: Cancelled transfers restore ownership** — **Validates: Requirements 5.2**
  - [x]* 7.8 **Property 8: Clear requires the hat-wearing Duck in the goal** — **Validates: Requirements 3.13–3.15, 8.4**
  - [x]* 7.9 **Property 9: Game over takes priority over clear** — **Validates: Requirements 7.9**
  - [x]* 7.10 **Property 10: State-based violations fire on entry** — **Validates: Requirements 4.1, 4.2, 4.4, 7.2, 7.4, 7.5**
  - [x]* 7.11 **Property 11: Walking never triggers F7** — **Validates: Requirements 7.7, 7.8**
  - [x]* 7.12 **Property 12: Game over freezes the game** — **Validates: Requirements 10.2**
  - [x]* 7.13 **Property 13: Checkpoint restore is consistent** — **Validates: Requirements 5.4, 6.9, 10.3–10.5**
  - [x]* 7.14 **Property 14: Wet and clothing states are independent** — **Validates: Requirements 6.1, 6.2, 6.7, 6.8**
  - [x]* 7.15 **Property 16: Only allowlisted transfers; hat moves only by Equip** — **Validates: Requirements 3.3, 3.5, 3.9, 5.8–5.10**
  - [x]* 7.16 **Property 17: Pond physics advances only while Duck is active** — **Validates: Requirements 1.8, 8.1, 8.2, 8.5**
  - [x]* 7.17 **Property 18: Pair doors keep Child with Adult** — **Validates: Requirements 4.9–4.12**
  - [x]* 7.18 **Property 19: duckInPond checkpoint requires both humans on the shore** — **Validates: Requirements 3.11, 10.7**

- [x] 8. View, input, and HUD
  - [x] 8.1 Write `src/view/deriveView.ts` (pure state → view model, `hatAttachedToDuck`)
    - _Requirements: 9.1, 9.5, 10.6_
  - [ ]* 8.2 **Property 15: View reflects the hat state** — **Validates: Requirements 10.6**
    - Not done as a fast-check property. `tests/view.test.ts` checks it on every tick of a real full-route playthrough instead.
  - [x] 8.3 Write `src/view/scene.ts` (Three.js primitives, zone boxes, text labels) and `src/view/camera.ts` (follow camera, 0.4 s switch transition, low Duck offset)
    - _Requirements: 1.4, 9.1, 9.2, 9.5_
    - Label sizing fix after Codex's Chrome check: `src/view/labels.ts` targets 12–22 CSS px and hides the active character's own label; re-checked by Codex in the low view and overview
  - [x] 8.4 Write `src/input/keyboard.ts` and `src/view/hud.ts` (state panel, prompts, GameOverScreen, clear screen) and `src/core/text.ts` (Japanese strings, item fiction, manners)
    - Also `src/core/guide.ts` (objective and nearby keys)
    - _Requirements: 5.6, 5.7, 7.10, 9.6_
  - [x] 8.5 Write `src/main.ts`: fixed 60 Hz loop with accumulator, max 5 ticks per frame, dev-build invariant check
    - Loop logic in `src/loop.ts`; focus loss clears keys
    - _Requirements: 1.6, 10.1_

- [ ] 9. Final verification
  - [x] 9.1 Run `npm run build` and `npx vitest --run`; fix failures
  - [ ] 9.2 Start the local dev server and record the local URL; manual checklist: camera switch, shapes and colors, HUD, labels
    - Historical primitive-build checklist, not a fresh request to repeat the route. Current PR #4 evidence is versioned in `docs/shoulder-view-verification.md` on `crew/browser-route-pilot`. Follow `.kiro/steering/verification-ownership.md`; the existing Codex supervisor owns normal-input play. This entry does not mark unmerged work or untested versions as passed.
    - Done: dev server at http://127.0.0.1:5173/. Partly checked by Codex in Chrome (first half of the route up to paying at reception, F1 and restart, and the label fix; see `progress.md`). Open: the second half of the route, camera transition feel, and F2–F7 screens in the browser. This is not a user-approval checkpoint.
    - Historical PR #2 cloud run: its browser tool could not reach the local server on 2026-11-20. That failed attempt is separate from the later versioned normal-input evidence in `docs/shoulder-view-verification.md`.
  - [x] 9.3 Record in the spec which Kiro features were used and what remains (final-model pipeline is still required)
    - See `progress.md`

- [x] 11. Simpler controls (2026-11-20 user request; Kiro Crew)
  - [x] 11.1 Remove T and G; drying at the bath-side exits and dressing at the locker are E candidates (Req 6.4, 6.8)
  - [x] 11.2 Towel `held` / `head` for humans (Req 6.10); Q dips only a held towel (Req 7.1); checkpoints keep it
  - [x] 11.3 One E candidate list for the action and the HUD hint; priority table in design.md
  - [x] 11.4 Objective and HUD follow the state (who is wet; locked vs unlocked sauna door)
  - [x] 11.5 Tests: `tests/controls-e.test.ts` (keyboard wiring, spots, priority, locker/F4, towel/F1/F2/F5, Duck, restore, E-only clear route)
  - [x] 11.6 Browser normal-input check of the new controls: Codex, fixed `5a7866f`. E-only interaction route CLEAR, T/G inactive, exit drying, locker clothing, sauna dry-before-unlock, towel/F1 and `paidReturned` towel restore. Overview-assisted positioning; exact observations in `docs/shoulder-view-verification.md`.

- [x] 12. Duck on water only (2026-11-20 user correction; Kiro Crew)
  - [x] 12.1 `LEVEL.duckWater` (tub, channel, hole) for movement, drop points and rendering; `shoreBoxes` + `stepDuckWater` (Req 2.8)
  - [x] 12.2 Put Duck down only on reachable water; refused otherwise (Req 2.6); drying Duck removed (Req 6.6)
  - [x] 12.3 `hatEquipped` spawn on the tub; every free Duck on water (checked on every Sim tick)
  - [x] 12.4 Guide, HUD and README text
  - [x] 12.5 Tests: `tests/duck-water.test.ts`; the full route and checkpoint tests run with the per-tick water check
  - [x] 12.6 Browser normal-input check: Codex, fixed `29eba52`. Movement stopped at four representative tub shores; an orbit-based diagonal probe stayed on water. Visible channel/coin round trip passed, humans re-wet in the channel and dried at the sauna, hat checkpoint restored Duck on water after real F1/R, carried Duck input and floor drop were refused, and the full route cleared. Overview-assisted positioning; exact evidence in `docs/shoulder-view-verification.md`.

- [x] 13. Child carries Duck to the coin channel (2026-11-20 user request; Kiro Crew)
  - [x] 13.1 `carriedBy: HumanId | null`; Child picks up before the hat, Adult after (`duckCarrierNow`); carrier anchor in tick, invariants, checkpoints (paidReturned keeps a Child-held Duck at the Child) — Req 3.10, 3.16
  - [x] 13.2 Coin channel separated from the tub by a 0.8 m dry gap; entrance sign; Child drop onto the channel switches to Duck — Req 3.16, 2.8
  - [x] 13.3 View: Duck at Child's `socket_hand_r` (no Child carry socket), facing like the carrier; Duck-owned items follow the drawn Duck; objective and hints name the carrier
  - [x] 13.4 Tests: Duck alone cannot reach the coin; real-input Child carry → channel → coin → Adult; input ignored with either carrier; refused drops; per-carrier view; paidReturned restore with Child holding Duck; dry gap blocks Duck both ways
  - [x] 13.5 Final normal-input play: Codex, `617ca58` early check → targeted carrier-name HUD fix → `83cc945` continuation CLEAR. Child carry/drop, water-channel coin and Adult handoff, carried-input/floor-drop refusal, real F3/R restoring a Child-held Duck at `paidReturned`, sauna/hat, Adult carry and pond goal passed. Overview-assisted positioning; no state injection. All-F/all-checkpoint manual suites were not repeated. Exact scope is in `docs/shoulder-view-verification.md`.

## PR #2 merge integration (2026-11-20)

Codex adapted the earlier Kiro property tests to the already-reviewed gameplay: current contextual E inputs, Child carrying before the hat and Adult afterward, the separated water channel, water-only drops and held-towel F1. Reachable stage generation reuses the current route helpers and adds a Child-carried stage; the coin-dialog and pond-shore prefixes are shared helpers. Core game code is unchanged. The state-edited cases are explicitly identified above; automatic state checks are not browser evidence. No repeated playthrough was performed.

Integrated validation: 219 tests passed across 16 files; the production build passed. The existing large-bundle warning remains. Source/index and distribution publication checks are recorded with the integration commit.

- [ ] 15. Women's bath entrance and F8 (2026-11-20 user request; Kiro Crew)
  - [x] 15.1 Spec: Req 7.11–7.14, design table and trigger semantics
  - [x] 15.2 Level: 男湯 noren, 女湯 doorway, opaque vestibule, raised step, receptionist behind a moved desk; `LEVEL.womensEntrance`
  - [x] 15.3 Rules: `F8`, `pushesIntoWomensEntrance`, order after F7; free-Duck step hint; reprimand on the game-over screen
  - [x] 15.4 Tests: Adult/Child attempts, carrying Duck, free Duck blocked without F8, idle/parallel/away/side-wall false positives, diagonal/run approaches, restart after F8, whole route (`tests/womens-entrance.test.ts`)
  - [ ] 15.5 Final normal-input check (Codex, joins the existing final check)

- [ ] 16. Growth and exit (2026-11-21 user request; Kiro Crew A, review by B)
  - [x] 16.1 Steering, KIRO_HANDOFF, specs (Req 11, design "Growth and exit"), README and English text
  - [x] 16.2 Core: one player, stages, milk pickup and atomic growth, high-handle doors, exit clear, guardian, three checkpoints; retire switching, transfers, carry, payment/key/hat, pond goal
  - [x] 16.3 Level: trough joined to the tub, kids' pool, Duck-only gap, child passage, Adult room and gate, front exit door, guardian spots, growth spots
  - [x] 16.4 View: one visible body per stage, milk placeholder, guardian, doors and handles, HUD, camera blend, growth cue
  - [x] 16.5 Tests: new route by normal inputs, milk rules, clearances, growth state, checkpoints, exit, F1–F8 regressions, view/HUD/camera
  - [x] 16.6 Final milk asset (`public/models/milk_bottle.glb`) by the asset role (cherry-picked 2026-11-22), connected in `ITEM_MODEL_URLS` with the primitive as load-failure fallback
  - [x] 16.7 Environment re-export (asset side, growth_v02, 9,907 architecture triangles) integrated in the loader (door contract), layout hash matching; then one full suite, tsc, build and source + dist scans; then one combined B review
  - [ ] 16.8 Final normal-input check (Codex), after B's review



- [ ] 17. Contextual help and physical notices (2026-11-22 user request; Codex implementation)
  - [x] 17.1 Record Req 12 and presentation design; supersede permanent objective/label requirements
  - [x] 17.2 Contextual control availability, compact HUD, persistent help setting and isolated settings input
  - [x] 17.3 Fixed facility notices and removal of descriptive floating labels
  - [x] 17.4 Focused regressions, full automated checks/build, independent review and publication checks
  - [ ] 17.5 Final normal-input/visual check in the designated supervisor's combined verification batch (not duplicated by this session)


- [ ] 18. Explore the sauna and open-air bath before Adult growth (2026-11-23 user request; Codex implementation)
  - [x] 18.1 Update Requirement 11 and current design, handoff, Japanese/English route descriptions; distinguish two-per-transition interpretation and provisional positions from explicit requests
  - [x] 18.2 Four unique bottles, two per transition, partial progress feedback, safe growth and consistent checkpoint restoration
  - [x] 18.3 Child requests adult accompaniment; guardian opens the kids' gate, walks to the sauna, and enters with Child; no solo-child entry or F5 bypass
  - [x] 18.4 Mandatory sauna/open-air pickups, both Child-bottle orders, no Adult growth trap; reuse existing model assets
  - [x] 18.5 Focused automated regression, production build, publication checks and one independent review
  - [ ] 18.6 Designated supervisor's one final normal-input playthrough on the fixed reviewed batch, plus scoped entry/refusal/recovery/visual checks; not duplicated by implementation or review agents


- [ ] 19. Populate the bath hall and react to growth (2026-11-23 user follow-up; same verification batch as task 18)
  - [x] 19.1 Record Requirement 13 and visual design; reuse existing credited human models and preserve playable clearance
  - [x] 19.2 Place bath-hall visitors and animate brief nearby surprise on genuine growth events only; ordinary pose restored afterward
  - [x] 19.3 Focused event/proximity/recovery tests, scene-budget validation and independent review with task 18
  - [ ] 19.4 Designated supervisor's combined final check: visible bath-hall population, nearby surprise, distant/first-pickup non-reaction and unchanged route clearance

Validation for tasks 18–19 is recorded in `docs/exploration-growth-verification.md`;
the normal-input items remain pending with the designated supervisor.


- [x] 20. Required exploration and safe return route (2026-12-01; Codex)
  - [x] 20.1 Require the narrow water hole, shallow pool, Child passage and all three sauna crowd gaps; collect four bottles in a safe order and preserve premature attempts
  - [x] 20.2 Adult retrieves its own key on the garden bank and uses the genkan shoe locker before exiting; save key and shoes with every checkpoint
  - [x] 20.3 Visible local prerequisites, bottle order, garden key/locker markers, physical notices and settings/R checkpoint rescue
  - [x] 20.4 Input-only full route, required-area coverage, reverse attempts, detours, every checkpoint continuation, rescue input isolation, view and geometry regressions; build and publication checks
  - [x] 20.5 Independent review of the final change, with required findings resolved
  - [x] 20.6 One final normal-input play on fixed game revision ea65752d, after the user's explicit handoff; clear screen and third-bottle live recovery observed. Scope: [route verification](../../../docs/exploration-route-verification.md)
