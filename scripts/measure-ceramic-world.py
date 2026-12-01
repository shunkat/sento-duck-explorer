"""Re-measure world opening and bench clearances against the preserved layout."""
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('world_measure', ROOT / 'scripts/measure-replaced-world.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
reference = ROOT / 'assets/sento_environment/quality/v05/measurements.json'
old = json.loads(reference.read_text())
report = module.measure(ROOT / 'public/models/sento_environment.glb', reference,
                        ROOT / 'assets/sento_environment/patch/growth_v02/layout.json',
                        expected_openings=19,
                        excluded_roots=('sauna_door', 'growth_kids_gate', 'growth_front_exit'))
report.update(coverage=old['coverage'], source_placement_count=old['source_placement_count'])
output = ROOT / 'assets/ceramic-refresh/environment/measurements.json'
output.write_text(json.dumps(report, indent=2) + '\n')
assert report['all_clearances_open'], 'Blocked route opening'
assert report['all_seating_boards_clear'], 'Visitor intersects a bench'
assert report['raw_degenerate_triangles'] == 0, 'Degenerate world triangles'
print(json.dumps({k: report[k] for k in ('export_sha256', 'export_bytes', 'architecture_triangles', 'npc_triangles',
                                       'all_clearances_open', 'all_seating_boards_clear', 'raw_degenerate_triangles')}))
