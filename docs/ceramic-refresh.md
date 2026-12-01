# Ceramic, water and asset refresh

The December 2026 revision rebuilds the project's 24 GLB outputs in Blender and
reworks their material response in Three.js. The user requested the whole asset
set, especially the water, tiled walls and a ceramic-tile Mount Fuji mural, and
authorized a change in production method. This supersedes the narrow pilot scope
for this revision; it does not record user approval of the resulting appearance.

The effective outputs are `public/models/*.glb`; their editable masters,
reproducible scripts, original inputs and measurements are linked from
[`assets/ceramic-refresh`](../assets/ceramic-refresh/README.md).

## Material and shape decisions

- Wall ceramic has color variation per tile, 2 mm rounded grout shoulders,
  tangent-space normals and separate matte mortar/glossy glaze roughness.
  Cream and teal tiles share normal/roughness resources. The floor uses a
  coarser, less glossy finish with local wetness around the bath and washstands.
- The original Fuji composition is preserved as a 30 by 10 fired-tile picture,
  with 155 mm pitch and 1.2 mm relief. Its new 1536 by 512 maps carry color,
  normals and roughness. The unmodified original painting remains in its source
  directory. The bath-facing UV orientation and panel envelope are preserved.
- Wood, dark stained wood, stone, plaster, metal, mirrors, cloth and straw use
  distinct surface responses. Newly authored microtextures are generated in
  Blender and packed into the native master and runtime GLB.
- All three basin LODs are rebuilt as a closed revolved vessel with a rolled lip.
  Other props use source-derived sculpt fairing, bevel normals, clearcoat or
  woven normal maps as appropriate. Their source histories and licenses remain
  intact. This is not a new Image-to-3D generation pass.
- Human faces, hair, skinning, outfits and sockets are preserved. Material maps
  separate the responses of skin, hair and fabric. NPC contour work protects
  the heads and seams; a trial that damaged hair silhouettes was rejected.
  These characters are refinements of the existing cast, not entirely new
  character designs.
- Water is a runtime effect, separate from the solid Blender environment. Five
  scales of moving surface normals, dielectric Fresnel, view-dependent alpha
  and a high-dynamic-range room probe replace the old predominantly matte
  appearance. Existing bounded Duck wakes retain their reset behavior. Alpha
  transmission is an approximation; it is not physically traced refraction.
  A 256 px local cubemap captures the static bath once after model installation.
  Only bath water, the mural and mirrors use that capture; outdoor surfaces keep
  their original reflection source. Characters, water and overlays are hidden
  during capture, then restored. The room image is not updated every frame and
  does not reflect moving characters or subsequently opened doors.
- A single daylight shadow pass uses the guardian and a small, camera-invisible
  player silhouette. The visible character model is unchanged. This keeps the
  conservative color-plus-shadow geometry bound below 60,000 triangles. Other
  objects keep their existing contact-shading patches.

The building's placement frames, doors, route, colliders, original mural source,
character sockets and LOD alignment remain authoritative. Retired coin, key and
hat outputs are also revised, but remain retired from gameplay.

## Budgets and reproduction

The steady-state whole-scene 60,000 submitted-triangle, 120-draw-call and 12 MB initial-model
budgets remain. One-time six-face reflection capture is initialization work,
separate from the steady-state budget. The environment allocation changes from 11 to at most 30 images
and 7 to 9 MB to accommodate embedded normal/roughness maps; it retains the
22,200 triangle, 10,000 architectural triangle and 18 material limits. Image
count alone does not represent texture cost. Shared maps avoid duplicate
resources, and actual output bytes are checked. The towel receives one 256 px
normal map in place of its previous textureless allocation.

Run the character and prop producers before the environment producer, then the
measurement and record scripts described in the asset README. Each producer
uses fixed preserved inputs so repeated runs do not progressively smooth the
meshes. All output models retain embedded resources and companion license files.

## Verification boundary

Reimported Blender renders establish exported material and shape behavior.
Isolated headless Chromium renders exercise the actual Three.js materials,
image decoding, shader compilation and fixed-camera views. They do not establish
normal-input completion of the game or performance on the user's phone. The
shared final-play owner remains responsible for the final normal-input pass.
The user authorized production publication of this revision on December 1, 2026.
The existing main-to-Pages workflow validates and publishes it; the current
[deployed revision](https://shunkat.github.io/sento-duck-explorer/version.json)
and [workflow result](https://github.com/shunkat/sento-duck-explorer/actions/workflows/pages.yml)
identify what is actually live. Publication does not establish normal-input
completion, physical-device performance or acceptance of the appearance.

The local final candidate passes 447 automated tests across 47 files and the
production build. Fixed-camera headless WebGL inspection covered seven views
for each of three player stages (21 samples), plus a mobile viewport and initial
game rendering. No shader, texture or JavaScript errors were reported. Screenshot
readback produced driver stall warnings; these captures are not an FPS benchmark.
The conservative geometry bound including the shadow pass is 59,254 triangles;
registered model downloads total 11,936,200 bytes. Exact sampled draw counts and
checks unperformed at asset verification are in the [validation record](../assets/ceramic-refresh/validation.json).
The build retains its existing large-JavaScript-chunk advisory.

For local visual review, run `npm run dev` and open
`/assets/ceramic-refresh/index.html` for before/after comparison or
`/tools/material-preview.html` for the animated fixed-camera material preview.
These review pages are not added to the production game's user flow.
