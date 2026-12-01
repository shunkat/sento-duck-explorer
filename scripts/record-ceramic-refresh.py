"""Record the measured Blender refresh, preserving every prior runtime export.

Run after node scripts/measure-ceramic-refresh.mjs and the Blender producers.
Only this revision's ledger entries are replaced on a repeated run. Previous
runtime rows keep their hashes and provenance and point at archived bytes.
"""
import csv
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/ceramic-refresh'
BASE = 'c132d40'
PREFIX = 'Ceramic refresh 2026-12-01; '
sha = lambda data: hashlib.sha256(data).hexdigest()
measurements = json.loads((OUT / 'measurements.json').read_text())
manifest = json.loads((ROOT / 'assets/manifest.json').read_text())
with (ROOT / 'assets/ledger.csv').open(newline='') as f:
    reader = csv.DictReader(f)
    fields = reader.fieldnames
    rows = [r for r in reader if not r['notes'].startswith(PREFIX)]

baseline = OUT / 'baseline'
baseline.mkdir(exist_ok=True)
for asset, measured in measurements.items():
    current = ROOT / 'public/models' / (asset + '.glb')
    assert sha(current.read_bytes()) == measured['sha256'], 'Stale measurements: ' + asset
    group = 'environment' if asset == 'sento_environment' else 'characters' if asset in ('child', 'adult') or asset.startswith('npc_') else 'props'
    record = json.loads((OUT / group / ('production.json' if group == 'environment' else asset + '.json')).read_text())
    assert record['sha256'] == measured['sha256'], 'Stale producer record: ' + asset
    original = subprocess.check_output(['git', 'show', f'{BASE}:public/models/{asset}.glb'], cwd=ROOT)
    archived = baseline / (asset + '.glb')
    if archived.exists():
        assert archived.read_bytes() == original, 'Conflicting baseline: ' + asset
    else:
        archived.write_bytes(original)
    old_path = f'public/models/{asset}.glb'
    archived_path = archived.relative_to(ROOT).as_posix()
    candidates = [r for r in rows if r['asset_id'] == asset and r['file'] in (old_path, archived_path)]
    assert len(candidates) == 1, 'Ambiguous runtime ledger: ' + asset
    previous = candidates[0]
    assert previous['sha256'] == sha(original), 'Baseline ledger hash mismatch: ' + asset
    previous['file'] = archived_path
    entry = manifest['assets'][asset]
    entry['measured'] = measured
    entry['revision'] = 'ceramic-v01'
    entry['notes'] = (record.get('method') or 'Blender surface rebuild: independent roughness response; preserved outfit rigs, named sockets and placement frames.')
    if asset == 'towel':
        entry['limits']['texture_px'] = 256
    if asset == 'sento_environment':
        entry['limits'].update(textures=30, glb_mb=9)
    method = entry['notes']
    common = dict(previous)
    common.update(creator='Project via Codex and Blender', method=method, tool_or_service='Blender; Three.js geometry inspection',
                  tool_version='Blender 5.2.4 LTS; Three.js 0.187.0', parent_asset=archived_path,
                  created_date='2026-12-01', status='done')
    final = dict(common)
    final.update(stage='final', file=old_path, sha256=measured['sha256'], notes=PREFIX +
                 f"{measured['triangles']} triangles; {measured['materials']} materials; {measured['images']} embedded images; "
                 f"{measured['glb_bytes']} bytes. Previous export preserved. Offline geometry/material inspection; runtime GPU and normal-input review are separate.")
    rows.append(final)
    blend_path = record.get('blend_file') or record['blend']
    blend = ROOT / blend_path
    assert sha(blend.read_bytes()) == record['blend_sha256'], 'Stale editable source: ' + asset
    editable = dict(common)
    editable.update(stage='blend', file=blend_path, sha256=record['blend_sha256'], notes=PREFIX +
                    'Editable packed Blender source for this runtime revision. Source rights and prior export retained; runtime review is separate.')
    rows.append(editable)

(ROOT / 'assets/manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
with (ROOT / 'assets/ledger.csv').open('w', newline='') as f:
    writer = csv.DictWriter(f, fieldnames=fields, lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
print('Recorded', len(measurements), 'exports and editable sources; preserved baseline', BASE)
