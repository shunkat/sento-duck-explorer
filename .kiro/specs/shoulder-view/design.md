# Design Document: Shoulder View

## Overview

The change lives in the view and input layers. The logic still takes a world-space move vector per tick, so `src/core`, `src/sim`, and `src/level` do not change. Data flow per frame:

```mermaid
flowchart LR
  K[KeyboardState<br/>WASD, J/L held] --> M[cameraRelativeMove<br/>rotate by CameraYaw]
  P[Mouse drag] --> Y[ShoulderCamera yaw]
  K --> Y
  M --> T[tick: unchanged logic]
  T --> V[deriveView: unchanged]
  V --> F[FacingTracker<br/>view-only]
  F --> S[GameScene: models turned to Facing]
  Y --> C[shoulderPose + obstacle clip]
  C --> S
```

All new math is pure and tested without WebGL: `src/view/shoulder.ts`.

## Decisions

| Topic | Choice | Status | Why / change cost |
| --- | --- | --- | --- |
| Yaw convention | Yaw 0 looks toward −Z; forward = (sin y, −cos y), right = (cos y, sin y) | Provisional | Yaw 0 reproduces the old mapping, so tests that walk with WASD still hold at the start |
| Orbit keys | J left, L right, 2.2 rad/s; mouse drag 0.005 rad/px | Provisional | Q, E, F, V, R, C are taken (T and G were taken until 2026-11-20, when they were removed). Low cost: constants |
| Camera follows facing? | Yes while moving: `followYaw` eases yaw toward the heading at rate 3/s. Manual orbit holds it for 1 s. No follow while standing (look around) or when the heading is over 100° off (walking toward the camera). Tab aligns at once. WASD maps against a yaw **latched** when a move key goes down and kept until all move keys are up, so following does not feed back into the input | Provisional (F-1; latch added after review N-1) | Holding A or D walks straight sideways while the camera swings behind the walk; no circling. Constants in `shoulder.ts` |
| Facing source | Direction of movement between frames, view-only | Matches PR #3 / final-assets ("facing from movement direction") | No logic field added |
| Camera profiles | Duck: dist 1.1, eye 0.42, side 0.22, look 0.22. Child: 2.3 / 1.5 / 0.42 / 0.6. Adult: 2.6 / 2.0 / 0.5 / 0.9 (m) | Provisional (Child and Adult lowered look point after review D-2 so the whole body is in frame) | Eye height ordered Duck < Child < Adult; all below the 2.7 m ceiling and Duck below the hole lid |
| Transitions | Character switch: 0.4 s blend, and each blended eye passes through `safeEye` (clear line to the new character, below the ceiling, under the hole lid). C on/off: instant cut | Provisional (Codex review fix) | A cut is simpler and safe; a fade can replace it later |
| Obstacle clipping | 2D segment vs. AABB (walls, NPCs, locked door blocker), boxes grown by 0.12 m. Two steps: pivot → shoulder point, then shoulder point → eye | Provisional | Walls are full height, so a 2D test is exact for walls. Two steps keep the camera in line inside the 0.4 m NarrowHole instead of collapsing onto Duck |
| Wall height | Visual walls 2.6 m, indoor ceilings at 2.7 m; Overview cuts walls to 1.0 m and hides ceilings | Provisional; **conflicts with final-assets design** (see below) | |
| NarrowHole | Visual lid over the corridor and a lintel above the hole at 0.55 m. Eye clamped to ≤ 0.45 m while it is inside the hole box | Provisional | The hole reads as a hole in the wall; the camera follows Duck inside |
| Carried Duck (Child, 2026-11-20) | The Child GLB has no `socket_carry`; Duck's center group is placed at the Child's `socket_hand_r` world position, turned like the Child (no socket tilt). Placeholder Child: 0.55 m center, 0.3 m in front. Never above the head, never on Adult | Provisional | No asset change |
| Carried Duck | Its GLB bottom follows Adult's `socket_carry` world position/rotation; current model-local anchor is (-0.24, 0.90, +0.20) m. The center group is offset by 0.15 m. Primitive fallback stays 0.3 m forward | Actual exported socket, verified with combined-model render and transform test | Logic keeps `duck.pos = adult.pos` |
| Labels | Zone and fixture labels depth-tested (hidden behind walls). Character and item labels stay on top. Screen-space declutter each frame: controlled character > key items > other characters > fixtures > rooms; a label overlapping a higher one is hidden. The controlled character's label shows in the overview only | Provisional (review D-4) | Pure `declutter` in `labels.ts`, tested |
| View after checkpoint load / new game | Camera yaw, input latch and facing reset to `CHECKPOINT_VIEW_YAW` (start looks toward the NarrowHole) | Provisional (N-1, D-1) | |
| Bodies next to the lens or in the way | Non-active characters fade (`bodyOpacity`: near the lens 0.6–1.3 m, or on the eye → controlled-character line, to 0.3) | Provisional (D-1, N-6) | |
| Orbit while walking | Manual orbit shifts the latched input yaw by the same delta; automatic follow does not | Provisional (N-4) | Keeps N-1 fixed and lets the player steer with J / L / mouse |
| Label placement | `declutter` moves a lower label up/down by whole heights (±2 steps) before hiding it. Route rooms rank with fixtures. Overview turns off depth test for room/fixture names | Provisional (N-5) | |
| Connected models | Duck, Child, Adult and sauna hat from asset main `2f0261d`; all reference → Meshy 6 Lite → Blender → GLB, CC BY 4.0 with notices and sidecars | Exact hashes/measurements in `assets/manifest.json`; structural tests | Environment/remaining props are still primitives; human meshes have no rig |
| Model entry point | `CHARACTER_MODEL_URLS` + `GameScene.setCharacterModel(id, root)`; loaded with three's `GLTFLoader` in `main.ts` | Provisional; narrow seam for PR #3 | See below |

## Alignment with PR #3 (ModelAdapter, open, not merged)

PR #3 (`feat/final-assets-model-adapter`) adds `src/view/models.ts` (`ModelLibrary.load/parse/get`, `findSockets`, `measureModel`, `checkBounds`) and `GameScene.useModels(lib)`. This spec reads it only; it does not merge, cherry-pick, or copy it.

Kept the same as PR #3:

- Export contract: meters, +Y up, front +Z, bottom-center origin; `rootY = centerY − radius` (Duck) and `centerY − height / 2` (humans).
- Socket names `socket_hat`, `socket_label`, `socket_carry`, `socket_hand_r`.
- Facing from the movement direction, view-only. A load error keeps the primitive and logs a warning.

Conflicts to resolve when PR #3 is merged:

1. **Facing math**: PR #3 computes facing inside `GameScene` from `lastPos`. This spec computes it in `FacingTracker` (pure, tested) and also uses it for the camera switch. Resolution: `useModels` should read facing from `FacingTracker`.
2. **Two entry points**: PR #3 has `ModelLibrary` + `useModels`; this spec has `CHARACTER_MODEL_URLS` + `setCharacterModel`. Resolution: keep `ModelLibrary` as the loader and let `useModels` call `setCharacterModel` per loaded character; then remove the direct `GLTFLoader` call from `main.ts`.
3. **Carried Duck**: PR #3 parents Duck's root to `socket_carry`. This branch applies the same socket world pose to Duck's center group with the 0.15 m offset. Keep one path, preserve the actual asset socket, and do not apply the fallback offset twice.
4. **Label anchor**: PR #3 moves the label to `socket_label`. This spec keeps the bottom-anchored label (commit `04cb179`). With a model, use the socket position as the anchor and keep the bottom anchoring.
5. **`scene.ts` edits overlap** (character construction and `render`). Expect a manual merge.

## Conflict with the final-assets design

`final-assets/design.md` sets visual walls to 1.0–1.2 m as a diorama cutaway, because the old follow cameras looked over the walls. The ShoulderCamera sits inside the rooms, so low walls would show every room at once and the camera rule "does not pass through walls" would mean little. This spec sets 2.6 m walls with ceilings and keeps the cutaway only for the Overview. The final-assets wall kit needs a 2.6 m height (or a modular upper part). That design should be updated when the bath kit is planned; this spec does not edit it.

## Conflict with the prototype spec

`prototype-core-gameplay/design.md` describes a fixed-direction follow camera ("W always means up the screen", in `camera.ts`). That line is replaced by a pointer to this spec. The old `followPose` and `CAMERA_OFFSET` are removed; `blendPose` stays for the switch blend.

## Model connection plan (concrete)

Our side stays a thin connection point. PR #3 stays with the Web side; this branch does not merge, cherry-pick or copy it.

| Responsibility | PR #3 (`src/view/models.ts`, `useModels`) | This branch |
| --- | --- | --- |
| Load and parse GLB, error fallback | `ModelLibrary.load/parse/get` | Lazy `GLTFLoader` in `main.ts`, only while `CHARACTER_MODEL_URLS` is non-empty (temporary) |
| Socket lookup | `findSockets` (4 names) | Model-local hat/hand/carry/label names; human contract checks before replacing primitives |
| Bounds check vs manifest | `measureModel`, `checkBounds` | none |
| Place model root, hide primitive | `useModels` + `render` | `GameScene.setCharacterModel(id, root)` |
| Facing | from `lastPos` in `GameScene` | `FacingTracker` (also drives the camera) |
| Hat on Duck | `placeHat` (position only — defect, Req 6.5) | `placeAtSocket`: world position and rotation, tested |
| Carried Duck | root at `socket_carry` | `placeCharacterAtSocket` applies world pose plus body-center offset; fallback stays 0.3 m forward |
| Model list | none | `CHARACTER_MODEL_URLS` in `src/view/modelEntry.ts` |

Unifying at integration (whoever merges second does this):

1. Keep `ModelLibrary` as the only loader. `main.ts` calls `lib.load(id, url)` for each `CHARACTER_MODEL_URLS` entry, then `scene.setCharacterModel(id, lib.get(id).root)`. Delete the direct `GLTFLoader` call.
2. `useModels` becomes a loop over loaded ids that calls `setCharacterModel`. Keep one placement code path.
3. Facing: remove `lastPos` from `GameScene`; use `FacingTracker`.
4. Hat: replace `placeHat` with `placeAtSocket` (position and rotation). Keep the Req 6.5 test.
5. Carry: retain the current tested root-on-socket placement, or parent Duck's GLB root to the socket while preserving label/fade behavior. Do not apply the 0.3 m primitive fallback offset to a loaded Adult. Held items follow each human's `socket_hand_r`; exactly one outfit is visible before first draw and on clothing changes.
6. Run both test files (`tests/models.test.ts` from PR #3, `tests/shoulder.test.ts`) after the merge.
7. PR #3's `tests/models.test.ts` asserts that every `assets/manifest.json` entry still has `measured === null`. That test cannot hold once a real asset is measured (the Duck GLB is the first). At integration the Web side replaces it with a bounds check of each measured entry against its limits (`checkBounds`), and keeps `null` allowed only for assets that do not exist yet.

### Integrated model assets

Duck, Child, Adult and the sauna hat are present and registered with relative `models/*.glb` URLs so the build base path is respected. Their reference images, original Meshy outputs, Blender scenes, final files and modification records were imported from asset main `2f0261d`. They retain Meshy's CC BY 4.0 license and distributed sidecars/notices. Neither environment primitives nor test fixtures are final assets.

The equipped hat group follows Duck's `socket_hat` world position and rotation, including while Duck is carried. A human-held hat follows that person's `socket_hand_r`. In both cases the hat model's inner-base origin sits at the group origin. An equipped fallback hat follows the actual Duck group even if Duck's GLB is missing. Shelf items and other unanchored items use the derived item position. In those non-socket cases the model is lowered by the primitive's half-height. Scale is never changed.

Human visibility switches between `outfit_clothed` and `outfit_bath` before first draw and on clothing changes. Each outfit includes the head, so `head_shared` is optional. Fade transitions mark the material for recompilation when crossing the transparent/opaque boundary; otherwise Three's OPAQUE shader can ignore the changed alpha. Labels use Euclidean distance to choose the desired text size, then camera-forward depth to convert that size into world units so off-axis sprites match declutter rectangles.

## Components

```ts
// src/view/shoulder.ts (pure)
export const CAMERA_PROFILE: Record<CharacterId, { dist; eye; side; look }>;
export function forwardOf(yaw): Vec2;  export function rightOf(yaw): Vec2;
export function cameraRelativeMove(move: Vec2, yaw: number): Vec2;     // Req 3.1
export function yawFromDirection(d: Vec2): number;                     // Facing as yaw
export function clipSegment(from: Vec2, to: Vec2, boxes: AABB[], margin): Vec2; // Req 4.1
export function shoulderPose(id, focus: Vec3, yaw, obstacles: Obstacles): Pose;  // Req 1.1, 4.1, 4.2
export class FacingTracker { update(view: View): void; yaw(id): number; moving(id): boolean } // Req 3.4
export function followYaw(yaw, heading, moving, sinceOrbit, dt): number;         // Req 1.5
```

- `FollowCamera` gains `yaw`, `orbit(delta)`, and `alignTo(yaw)`. On a switch it aligns to the new character's Facing and blends 0.4 s (existing).
- `KeyboardState.orbit()` returns −1, 0, or 1 from held J / L.
- `main.ts` rotates `takeFrame().move` with `cameraRelativeMove` before `advance`, feeds orbit input and mouse drag to the camera, and loads `CHARACTER_MODEL_URLS`.
- `GameScene`: 2.6 m opaque walls, ceilings, hole lid and lintel; `setOverview(on)` cuts walls and hides ceilings; characters turned by `modelRotationY(yaw) = π − yaw`; a small front marker on the human primitives so the back is visible; Duck's beak at +Z.

## Testing

- `cameraRelativeMove`: yaw 0 keeps the old mapping; yaw π/2 maps W to +X; length stays ≤ 1.
- `shoulderPose`: eye behind and right of the character; eye height Duck < Child < Adult; below the ceiling; inside the NarrowHole the eye stays inside the corridor and under the lid.
- `clipSegment`: a camera behind a wall is pulled in front of it; no segment from a character to its eye crosses an Obstacle at sampled positions along the route.
- `FacingTracker`: moving sets the facing; standing keeps it; a carried Duck follows Adult.
- `KeyboardState.orbit`: J / L held.
- Existing suites unchanged except the old camera offset tests, which move to the new profiles.
- Browser: single-key checks by Crew (C toggle, switch). Held-key play is done later by Codex via live takeover and recorded as such.

## PR #3 merge integration (2026-11-20)

The earlier integration plan above is now implemented: `ModelLibrary` is the single runtime GLB loader and `GameScene.useModels` delegates to `setCharacterModel` / `setItemModel`. As each load completes, existing roots are left in place and missing or invalid human models keep their current display. Crew facing, clothing, labels, held-item sockets, Child/Adult carry placement, hat rotation and camera behavior are retained; the older PR #3 movement and Adult-only carry paths are removed during conflict resolution. Core rules, assets and dependencies are unchanged. ModelLibrary fixture/real-GLB checks and renderer-free scene integration tests cover this boundary. No new normal-input/browser result is claimed.

## Persistent minimap (2026-11-22)

Supersedes the C-toggle moving 3D Overview described above (history kept). Requirements: "Update 2026-11-22: Persistent minimap".

```ts
// src/view/minimap.ts
export class MiniMap {
  constructor(root: HTMLElement, level: Level, onExpandedChange: (open: boolean) => void);
  get expanded(): boolean;
  setExpanded(open: boolean): void;   // reports transitions only
  toggle(): void;                     // root calls this once for C
  update(state: GameState, yaw: number): void; // display only
  dispose(): void;
}
export function levelBounds(level, pad?): MapBounds;
export function headingOnMap(yaw): Vec2;      // yaw 0 → (0,-1), π/2 → (1,0)
export function playerTransform(pos, yaw): string;
export function mapLabels(level): MapLabel[]; // grouped labels, kept off the milk bottles
```

DOM: `button.minimap-button` (`.minimap-title` 館内マップ, `.minimap-north`, mini `svg.minimap-svg`, `.minimap-caption` タップで拡大) and `dialog.minimap-dialog` (`header.minimap-header` with `.minimap-title` and `button.minimap-close`; `.minimap-body` around the large `svg.minimap-svg`; `.minimap-legend`; `.minimap-note`). SVG layers in order: zones (reverse of `LEVEL.zones`, small zones on top), `.minimap-water` (`LEVEL.duckWater`), `.minimap-wall`, `.minimap-fixtures` (water fixtures get a rim plus inner water), `.minimap-doors`, `.minimap-labels` (large only), `.minimap-milks`, `.minimap-player`. Static geometry is built once; `update` changes only the player transform, milk `display` and high-door state.

Behavior: native `showModal()` gives focus containment and background inertness. The close button takes focus on open; closing restores the previous focus, or the mini button. Close button, `cancel` and Escape keydown all close through one path with one callback. A `close` event that arrives after a reopen is ignored (acts only when `dialog.open` is false). Pointer, mouse, touch and click events from the button and dialog stop propagating. `dispose()` closes an open map first so the root resumes the game.

Verification: `tests/minimap.test.ts` uses a small fake DOM (the test environment is Node) for module event/state behaviour. All 18 cases passed in the integrated suite. Native Escape, modal inertness and layout are separate browser acceptance items. Exact validation and scope: `docs/minimap-verification.md`.

## Control usability and phone support (2026-11-22)
Implemented by Kiro in this branch from the existing code. Decisions are provisional and can be changed.
- **Camera** (`view/camera.ts`, `view/shoulder.ts`): `FollowCamera` keeps `yaw` and `pitch` and changes them only through `orbit`, `tilt`, `recenter` and `lookAlong`. `update(id, focus, dt, obstacles)` follows the position only; a stage change starts the 0.4 s profile blend and keeps both angles. `moveYaw` is the current yaw (0 in the overview). `followYaw` and the input latch were removed. `shoulderPose(..., pitch)` shifts only the look-at point by `tan(pitch) * 4 m`; `safeEye` is untouched, so wall, ceiling and hole safety do not depend on the pitch. Pitch is bounded by `PITCH_MIN/PITCH_MAX`.
- **E target** (`core/actions.ts`): `CANDIDATES` has milk, drying, clothing and high door. `interactTarget` returns the same candidate as `interact` with kind, id, label and anchor; door anchors are moved 0.3 m toward the player. `highDoorInReach` adds a line check against all walls except the door's own panel. `InputFrame.toggleTowel` (T / menu) is a separate action in `core/tick.ts` and never part of E.
- **Target feedback** (`view/targetFeedback.ts`, `view/targetPlacement.ts`, `view/occlusion.ts`): a ring outline and a canvas-text sprite, both with ordinary depth testing, created on first use and removed from the scene when there is no target (and when any modal opens). `choosePromptPlace` returns "world" only when the target is in front of the camera, no drawn mesh hides it and the whole text rectangle fits the viewport minus UI margins; otherwise "hud" (compact HUD prompt) or "none" (help off). "Hidden" is decided by a ray from the eye to the text against the real scene meshes that are visible, opaque and depth-writing (`occluders`/`lineBlocked`; hidden LODs, faded bodies and transparent surfaces do not count), refreshed every third frame.
- **Input** (`input/look.ts`, `input/session.ts`, `input/controlSettings.ts`, `input/touch.ts`, `view/touchUi.ts`, `main.ts`): `MouseLook` is DOM-free (click-to-lock, right-drag, invert-Y, sensitivity, drag-only; handles Promise, void and throwing `requestPointerLock`). A lock request carries an epoch; every boundary (modal, blur, hide, outcome, rotation, restart) invalidates it, so a late grant is given back and only a new click may capture again. `InputSession` owns these boundaries for `main.ts`: it releases tracked DOM pointer captures and the lock on game over, rotation and every clear, forbids capture while not playing, and turns an ordinary-play Escape (no capture, drag-only, refused lock) into the settings pause. `gateRestartFrame` makes the restart press the whole tick input, and `advance` ends the update after a restoring tick. `TouchInput` owns one stick pointer and one look pointer, releases by pointer id only, and implements the tap-toggled run. `TouchUi` builds the pad, buttons and the native `<dialog>` menu. Any modal calls the shared clear (keys, presses, touch, run, accumulator, `last`).
- **Recovery and lifecycle** (`lifecycle.ts`, `view/hud.ts`, `main.ts`): `Lifecycle` has away / contextLost / contextRestored. The frame loop neither draws nor advances while blocked. Orientation changes clear inputs; address-bar resizes do not. Restart buttons and the pause overlay use event delegation; they are scrollable panels (safe centring) above the touch layer and the map, and behind them the touch controls, the map and the settings button are inert/disabled.
- **Rendering** (`view/renderQuality.ts`): pixel ratio caps 2 / 1.5 / 1.25. `scene.resize` uses the container's actual size and recomputes the pixel ratio. The renderer keeps `antialias: true`; no shadows are enabled in the scene (no shadow map is configured), so no shadow claim is made. All 18 registered GLBs (9,979,044 bytes) are still requested at startup, now with a progress line; load prioritization is deferred until a device measurement shows a need.
- **Layout** (`index.html`): `#app` uses `100vh` with a `100dvh` override; the touch layer and safe-area insets use `env(safe-area-inset-*)` plus 12 px. Dialogs use `touch-action: pan-y`; the game surface uses `touch-action: none`.
- **Open verification** (real devices, supervisor's single final pass): multi-touch, safe areas and dynamic bars, pointercancel/capture loss, background and rotation, WebGL context loss and the actual frame rate (target about 30 fps in normal scenes). Desktop emulation covers geometry only.

## Mobile camera framing (2026-11-23)

The user approved Codex for this camera batch after the actual Kiro retry stopped
at its monthly usage limit. This is separate from the earlier Kiro controls work.

- `FollowCamera.setViewport(width, height, touch)` receives actual canvas dimensions
  in `main.resize`, including coarse startup and the first later touch. Rendering
  updates aspect immediately. `MobileCameraFraming` interpolates mobile framing
  over 0.3 seconds, independently from the 0.4-second growth transition, retaining
  manual yaw/pitch and avoiding a reset on same-orientation browser-bar resizes.
- Mobile distance / lateral offset in metres: duck 1.7 / 0.03, child 2.9 / 0.04,
  adult 3.6 / 0.05. Eye heights remain 0.42 / 1.5 / 2; look heights are
  0.22 / 0.4 / 0.65. Vertical FOV interpolates continuously from 55 degrees in
  landscape to 65 at aspect <= 0.5. Desktop retains its original profiles and FOV.
- `shoulderPose` accepts the optional presentation profile. The existing
  `safeEye` checks apply to the desired eye and every intermediate growth pose.
  Wall contraction is immediate for safety; mobile distance recovery eases out
  over at most about 0.3 seconds without adding lag to movement or manual yaw.
- Compression opacity uses actual horizontal eye distance relative to the
  current preferred distance, with a smooth response between ratios 0.35 and
  0.85. The active body reaches a minimum opacity of 0.25; opacity changes at
  at most 5 units per second and restores exactly to 1 in free space. `Pose`
  carries the FOV and active-body opacity to `GameScene.render` before feedback
  projection. Overview resets both; desktop defaults are 55 and 1. Non-active
  body fading and the separate position rings retain their existing behavior.
- No world model size, mesh asset, collider, speed, water, growth or F1–F8 rule
  changes. Automated production-geometry projections and renderer/entry-point
  integration are complemented by the designated supervisor's final fixed-version
  check; physical phone multitouch and performance remain separate, unverified work.

### Touch-look direction follow-up (2026-11-23)

After the mobile camera release, the user requested a view direction opposite
to finger movement. `TouchInput.lookMove` now supplies yaw `-dx * rate` and
pitch `dy * rate`. `main` still applies sensitivity and the existing invert-Y
preference once. This changes only touch look; desktop mouse, J/L, stick movement,
manual camera framing and pitch bounds retain their existing paths. Codex made
this user-directed follow-up to the approved mobile-camera work. No new assets,
dependencies, service settings or gameplay rules are involved.

## Welcoming startup — original implementation, 2026-12-01

Codex implemented the requested startup presentation in a worktree based on
`39b55e0`. The provisional visual choice is an original inline SVG duck on pale
teal water, animated only with CSS transforms/opacity. This is MIT-covered UI
code, not a replacement 3D asset; no external artwork or dependency was added.

`index.html` provides the initial screen before scripts load. `bootstrap.ts`
imports only the lightweight `LoadingScreen` and dynamically imports the game;
the game/Three.js download no longer gates the initial artwork. `main.ts`
connects actual settled model counts to a native progress element. Its final
step is the first rendered scene, not a simulated percentage or timer. There
is no minimum animation duration; a 240 ms CSS fade does not delay gameplay.

The frame loop skips simulation while loading. Keyboard/pointer sessions and
background controls are gated, then input and elapsed time are cleared at the
handoff. The loader owns `app`/`hud` inertness; existing UI synchronization owns
map/touch inertness so a pause remains blocked. Context loss releases the
loading screen to the established recovery UI. Failed model loading/presentation
settles with the existing HUD warning. After 15 seconds, an optional button can
start with primitives without cancelling background requests. Game startup or
initial draw exceptions display a reload button. Reduced-motion CSS disables
the decorative movement and fade.

### Model-complete entry and duck play

The original startup was implemented by the parent Codex. For this follow-up, Kiro Crew manages the work and its Conductor implements it directly using Codex.

The bootstrap handles duck-button clicks before importing the game. The native button supplies touch, mouse and keyboard activation. A fixed SVG group supplies the droplets. Each press reuses the same nodes and replaces one animation timeout. Reduced motion keeps the caption and count. The caption is separate from the loading status and progress.

Main reports settled model attempts. The loader reserves the last progress step for the first successful render. The slow-load timer offers reload while requests continue. Context loss keeps the loader up until restoration, model settlement and a successful draw in any arrival order permitted by WebGL. Main checks the context after that draw to catch a lost context before its event is delivered. A fatal startup error keeps the loader in its retry state. Both terminal states remove the duck listener and clear the timers. After entry, the usual pause and recovery controls take over.
