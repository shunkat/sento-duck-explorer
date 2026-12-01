# Crafted prop masters

These assets use directly authored Blender surfaces together with the retained
project meshes. They are distinct from a new Image-to-3D generation pass.
The original Meshy-derived Duck, stool and hat retain their CC BY 4.0 attribution;
the coin/key retain their Quaternius source attribution. See the corresponding
`public/models/*.LICENSE.txt` notices. Original project modifications and the
new basin topology use the project MIT license.

The wash basin and all three distance profiles were reconstructed as a closed
revolved surface with a rolled lip, concave interior and supported heel. Duck,
stools and the bottle use feature-constrained sculpt fairing: UV seam duplicates
are welded before fairing, while openings, contacts and accessory frames stay
anchored. The original face, paired eye geometry and attachment sockets are
retained. Soap has a subtly concave shoulder and a damp polished finish. Metal
props use corrected weighted bevel normals. All three washing LODs use the same
surface finish and placement frame.

Materials distinguish rubber, polished plastic, glass-coated milk, matte paper,
cotton, felt and metal. Cloth uses an original 256-pixel tangent-space normal map
for interlaced yarn, with sheen. The towel adds this texture allocation to its
previous textureless contract. Physical clearcoat is authored in Blender and
exported through glTF material extensions, rather than painted highlights.

Each `<asset>.blend` is an editable, packed master. Each `<asset>.json` identifies
the construction-input hash, replaced-export hash, output hash, measurement,
method and master. All three basin LODs use the same fixed high-detail basin as
their construction input; their replaced-export hashes remain distinct. These are
actual export/reimport measurements. They do not establish gameplay performance
or user acceptance. Bounds, sockets and gameplay colliders remain separate.

Regenerate from the fixed source revision retained in git:

```sh
Blender --background --python-exit-code 1 --python scripts/rebuild-hero-props.py
Blender --background --python-exit-code 1 --python scripts/rebuild-hero-props.py -- --render-only --only duck,wash_basin,bath_stool,towel,hat_sauna_duck,milk_bottle,soap,coin_500,sauna_key
```

The script rebuilds the runtime exports deliberately. Original input GLBs are
read from the fixed source revision into private scratch storage, so repeated
runs do not compound smoothing. Historical source assets remain unchanged.

[Fixed-lighting before/after gallery](comparison.html) shows the actual GLBs in
an identical studio setup. It compares object geometry/materials, not game
lighting. The normal-mapped fibres are intentionally small at game scale.
