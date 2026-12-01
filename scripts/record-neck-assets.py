"""Record the neck-only revision after integration and runtime measurement.

node scripts/measure-ceramic-refresh.mjs assets/human-neck/quality/runtime-measurements.json
python3 scripts/record-neck-assets.py

Historical ceramic records are retained. Previous runtime ledger rows point to
the exact archived release bytes, while new rows describe the corrected files.
"""
from __future__ import annotations

import csv
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/human-neck'
BASE = '39b55e0'
PREFIX = 'Human neck revision 2026-12-01; '
MODELS = [role + suffix for role in ('npc_staff', 'npc_seated', 'npc_bath_standing', 'npc_bath_tattooed')
          for suffix in ('', '_lod_far')]
sha = lambda data: hashlib.sha256(data).hexdigest()


def main():
    measurements = json.loads((OUT / 'quality/runtime-measurements.json').read_text())
    manifest = json.loads((ROOT / 'assets/manifest.json').read_text())
    with (ROOT / 'assets/ledger.csv').open(newline='') as f:
        reader = csv.DictReader(f)
        fields = reader.fieldnames
        rows = [r for r in reader if not r['notes'].startswith(PREFIX)]
    (OUT / 'baseline').mkdir(parents=True, exist_ok=True)
    for asset in [*MODELS, 'sento_environment']:
        runtime_path = f'public/models/{asset}.glb'
        runtime = (ROOT / runtime_path).read_bytes()
        measured = measurements[asset]
        assert measured['sha256'] == sha(runtime), f'Stale measurement: {asset}'
        record_path = 'environment-audit.json' if asset == 'sento_environment' else asset + '.json'
        production = json.loads((OUT / 'quality' / record_path).read_text())
        assert production['sha256'] == sha(runtime), f'Stale production record: {asset}'
        original = subprocess.check_output(['git', 'show', f'{BASE}:{runtime_path}'], cwd=ROOT)
        assert production['source_sha256'] == sha(original), f'Source mismatch: {asset}'
        archived_path = f'assets/human-neck/baseline/{asset}.glb'
        archived = ROOT / archived_path
        if archived.exists():
            assert archived.read_bytes() == original, f'Conflicting archive: {asset}'
        else:
            archived.write_bytes(original)
        previous = [r for r in rows if r['asset_id'] == asset and r['file'] in (runtime_path, archived_path)]
        assert len(previous) == 1, f'Ambiguous runtime ledger: {asset}'
        previous = previous[0]
        assert previous['sha256'] == sha(original), f'Previous ledger mismatch: {asset}'
        previous['file'] = archived_path
        method = ('Localized smooth neck narrowing in Blender; matching near/far profiles; exact UVs, textures, '
                  'topology, head/hand shapes and placement envelope retained.')
        if asset == 'sento_environment':
            method = ('Exact-payload integration of seven corrected NPC necks from the standalone Blender assets; '
                      'all architecture, materials, textures, UVs, indices and node transforms retained.')
        manifest['assets'][asset].update(measured=measured, revision='human-neck-v01', notes=method)
        common = dict(previous)
        common.update(creator='Project via Codex and Blender', method=method,
                      tool_or_service='Blender; Python GLB integration; Three.js geometry inspection',
                      tool_version='Blender 5.2.4 LTS; Three.js 0.187.0', parent_asset=archived_path,
                      created_date='2026-12-01', status='done')
        final = dict(common)
        final.update(stage='final', file=runtime_path, sha256=sha(runtime), notes=PREFIX +
                     f"{measured['triangles']} triangles; {measured['materials']} materials; {measured['images']} embedded images; "
                     f"{measured['glb_bytes']} bytes. Previous export preserved; exact preservation audit retained. "
                     'Normal-input verification is separate.')
        rows.append(final)
        if asset != 'sento_environment':
            blend = production['blend']
            assert sha((ROOT / blend['file']).read_bytes()) == blend['sha256'], f'Stale Blender master: {asset}'
            editable = dict(common)
            editable.update(stage='blend', file=blend['file'], sha256=blend['sha256'], notes=PREFIX +
                            'Editable packed Blender master for the localized neck correction; prior sources and provenance retained.')
            rows.append(editable)
        notice = ROOT / 'public/models' / f'{asset}.LICENSE.txt'
        addition = ('\n2026-12-01 neck proportion correction: localized source-derived Blender edits\n'
                    'and exact-payload environment integration by the Sento Duck Explorer project.\n'
                    'Original source credits and licenses above remain applicable.\n'
                    'Editable NPC masters, methods and preservation records: assets/human-neck/.\n')
        text = notice.read_text()
        if '2026-12-01 neck proportion correction:' not in text:
            notice.write_text(text.rstrip() + '\n' + addition)
    (ROOT / 'assets/manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
    with (ROOT / 'assets/ledger.csv').open('w', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=fields, lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)
    print('Recorded eight NPC masters and nine runtime exports; historical ceramic evidence retained.')


if __name__ == '__main__':
    main()
