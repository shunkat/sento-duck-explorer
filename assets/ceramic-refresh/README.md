# Ceramic refresh production

All 24 runtime GLBs were rebuilt or refinished through Blender 5.2.4. The
original model and texture source licenses continue to apply. Original material
maps and script-authored changes use the project's MIT license. No paid assets,
external generation service or new third-party download is part of production.

- [Environment](environment/production.json): full surface library and packed
  `environment/sento_environment__ceramic.blend`.
- [Props and Duck](props/README.md): thirteen outputs, including all washing LODs.
- [Characters](characters/README.md): ten outputs with preserved faces and rigs.
- [Technical design](../../docs/ceramic-refresh.md).
- [Visual comparison](index.html): actual exported assets and fixed-camera views.

The `baseline` directory preserves all 24 input runtime GLBs from `c132d40`.
These are restoration/provenance inputs, not the active runtime assets. Their
licenses are the corresponding original `public/models/*.LICENSE.txt` notices.
The ledger retains both historical inputs and the current candidate outputs.

```sh
Blender -b --python-exit-code 1 --python scripts/rebuild-character-materials.py
Blender -b --python-exit-code 1 --python scripts/rebuild-hero-props.py
Blender -b --python-exit-code 1 --python scripts/rebuild-sento-surfaces.py
node scripts/measure-ceramic-refresh.mjs
Blender -b --python-exit-code 1 --python scripts/measure-ceramic-world.py
python3 scripts/record-ceramic-refresh.py
```

The character producer's `complete.json` must match the character outputs before
the environment is built. Measurements and SHA-256 values describe exact files;
they do not mean user acceptance, final playthrough or a deployed release.
