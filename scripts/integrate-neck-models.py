"""Integrate the corrected NPC necks without rebuilding the ceramic environment.

Run after scripts/refine-human-necks.py. Every run starts from the fixed ceramic
release, so edits do not accumulate. Only embedded NPC POSITION/NORMAL rows and
their source hashes can change; architecture, textures and node transforms are
preserved byte for byte (the JSON container is serialized again).
"""
from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path
import re
import runpy
import struct
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BASE = '39b55e0'
OUT = ROOT / 'assets/human-neck/quality'
HELPERS = runpy.run_path(str(ROOT / 'scripts/replace-background-npcs.py'))
Glb = HELPERS['Glb']
require = HELPERS['require']
descendants = HELPERS['descendants']
sha = lambda data: hashlib.sha256(data).hexdigest()


def baseline(asset):
    path = f'public/models/{asset}.glb'
    raw = subprocess.check_output(['git', 'show', f'{BASE}:{path}'], cwd=ROOT)
    return Glb(path, raw=raw)


def primitive(glb):
    require(len(glb.doc['meshes']) == 1, 'Expected one NPC mesh')
    primitives = glb.doc['meshes'][0]['primitives']
    require(len(primitives) == 1, 'Expected one NPC primitive')
    return primitives[0]


def row_offset(glb, accessor, row):
    a = glb.doc['accessors'][accessor]
    v = glb.doc['bufferViews'][a['bufferView']]
    require(a['componentType'] == 5126 and a['type'] == 'VEC3', 'Expected float VEC3')
    return v.get('byteOffset', 0) + a.get('byteOffset', 0) + row * v.get('byteStride', 12)


def encode(doc, binary):
    data = json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode()
    data += b' ' * (-len(data) % 4)
    require(len(binary) % 4 == 0, 'Preserve padded BIN chunk')
    return (struct.pack('<4sII', b'glTF', 2, 28 + len(data) + len(binary))
            + struct.pack('<I4s', len(data), b'JSON') + data
            + struct.pack('<I4s', len(binary), b'BIN\0') + binary)


def inherited_image_audit(source, target):
    """Keep original textures; classify the ceramic export's resolution EXIF.

    Blender's ceramic export includes numeric X/Y resolution TIFF tags. The
    legacy NPC checker rejects every EXIF chunk, so it cannot describe this
    already-shipped world. Permit only those numeric tags, never arbitrary
    inherited text, and prove all image payloads are exactly unchanged.
    """
    require(not re.search(r'/(?:Users|home)/[^/\s]+|file://|(?:\.local|\.private)/',
                          json.dumps(target.doc)), 'Private path in GLB metadata')
    reports = []
    for before, after in zip(source.doc.get('images', []), target.doc.get('images', [])):
        raw = target.view_bytes(after['bufferView'])
        require(raw == source.view_bytes(before['bufferView']), 'An embedded image changed')
        report = {'name': after.get('name', ''), 'payload_unchanged': True, 'resolution_exif_only': False}
        if after.get('mimeType') == 'image/png':
            require(raw[:8] == b'\x89PNG\r\n\x1a\n', 'Invalid PNG header')
            at = 8
            while at < len(raw):
                require(at + 12 <= len(raw), 'Truncated PNG')
                size = struct.unpack_from('>I', raw, at)[0]
                kind = raw[at+4:at+8]
                require(at + size + 12 <= len(raw), 'Truncated PNG chunk')
                require(kind not in (b'tEXt', b'iTXt', b'zTXt'), 'Embedded PNG text metadata')
                if kind == b'eXIf':
                    data = raw[at+8:at+8+size]
                    require(len(data) == 54 and data[:2] in (b'II', b'MM'), 'Unexpected EXIF structure')
                    endian = '<' if data[:2] == b'II' else '>'
                    magic, offset = struct.unpack_from(endian + 'HI', data, 2)
                    require(magic == 42 and offset == 24, 'Unexpected TIFF layout')
                    require(struct.unpack_from(endian + 'H', data, offset)[0] == 2, 'Unexpected EXIF tags')
                    tags = [struct.unpack_from(endian + 'HHII', data, offset + 2 + i*12) for i in range(2)]
                    require(tags == [(0x11a, 5, 1, 8), (0x11b, 5, 1, 16)], 'Unexpected EXIF content')
                    require(struct.unpack_from(endian + 'I', data, 50)[0] == 0, 'Unexpected EXIF continuation')
                    report['resolution_exif_only'] = True
                at += size + 12
            require(at == len(raw), 'Invalid PNG extent')
        reports.append(report)
    return {'private_paths_in_json': False, 'images': reports,
            'inherited_resolution_exif_images': sum(r['resolution_exif_only'] for r in reports)}


def integrate():
    old = baseline('sento_environment')
    doc = copy.deepcopy(old.doc)
    binary = bytearray(old.binary)
    allowed = bytearray(len(binary))
    roles = {}
    slot_reports = []
    edited_accessors = set()
    changed_hash_nodes = set()
    mesh_owners = {}
    for i, node in enumerate(doc['nodes']):
        if 'mesh' in node:
            mesh_owners.setdefault(node['mesh'], set()).add(i)
    slots = [(i, n) for i, n in enumerate(doc['nodes']) if n.get('name', '').startswith('npc_slot_')]
    require(len(slots) == 7, 'Expected the seven existing environment NPC slots')
    for slot_index, slot in slots:
        role = slot['extras']['npc_role']
        require(role in ('npc_staff', 'npc_seated', 'npc_bath_tattooed'), 'Unexpected embedded NPC role')
        if role not in roles:
            source = baseline(role)
            target = Glb(ROOT / 'public/models' / f'{role}.glb')
            old_p, new_p = primitive(source), primitive(target)
            require(source.raw != target.raw, f'Corrected model is not ready: {role}')
            require(source.accessor_rows(old_p['indices']) == target.accessor_rows(new_p['indices']),
                    f'NPC topology changed: {role}')
            require(source.accessor_rows(old_p['attributes']['TEXCOORD_0']) ==
                    target.accessor_rows(new_p['attributes']['TEXCOORD_0']), f'NPC UVs changed: {role}')
            require(source.doc['materials'] == target.doc['materials'], f'NPC materials changed: {role}')
            require([source.view_bytes(im['bufferView']) for im in source.doc.get('images', [])] ==
                    [target.view_bytes(im['bufferView']) for im in target.doc.get('images', [])],
                    f'NPC images changed: {role}')
            roles[role] = (source, target, old_p, new_p)
        source, target, old_p, new_p = roles[role]
        subtree = descendants(doc, slot_index)
        mesh_nodes = [i for i in subtree if 'mesh' in doc['nodes'][i]]
        require(len(mesh_nodes) == 1, f'Unexpected subtree: {slot["name"]}')
        node = doc['nodes'][mesh_nodes[0]]
        require(mesh_owners[node['mesh']] <= subtree, 'NPC mesh shared outside its slot')
        prims = doc['meshes'][node['mesh']]['primitives']
        require(len(prims) == 1, 'Expected one embedded NPC primitive')
        p = prims[0]
        require(old.accessor_rows(p['indices']) == source.accessor_rows(old_p['indices']),
                'Embedded NPC topology differs from standalone source')
        require(old.accessor_rows(p['attributes']['TEXCOORD_0']) ==
                source.accessor_rows(old_p['attributes']['TEXCOORD_0']), 'Embedded NPC UV mismatch')
        counts = {}
        for semantic in ('POSITION', 'NORMAL'):
            index = p['attributes'][semantic]
            old_rows = source.accessor_rows(old_p['attributes'][semantic])
            new_rows = target.accessor_rows(new_p['attributes'][semantic])
            world_rows = old.accessor_rows(index)
            require(len(old_rows) == len(new_rows) == len(world_rows), 'Vertex count mismatch')
            delta = max(abs(a-b) for x, y in zip(old_rows, world_rows) for a, b in zip(x, y))
            require(delta == 0 if semantic == 'POSITION' else delta < .0003,
                    f'Embedded source correspondence failed: {slot["name"]} {semantic}')
            changed = [i for i, (before, after) in enumerate(zip(old_rows, new_rows)) if before != after]
            require(changed, f'No corrected {semantic} rows: {role}')
            require(index not in edited_accessors, 'Unexpected shared editable accessor')
            edited_accessors.add(index)
            for i in changed:
                start = row_offset(old, index, i)
                binary[start:start+12] = struct.pack('<3f', *new_rows[i])
                allowed[start:start+12] = bytes([1]) * 12
            # Only refresh existing range metadata; never alter layout/counts.
            accessor = doc['accessors'][index]
            changed_set = set(changed)
            patched = [new_rows[i] if i in changed_set else row for i, row in enumerate(world_rows)]
            for key, operation in [('min', min), ('max', max)]:
                if key in accessor:
                    accessor[key] = [operation(row[axis] for row in patched) for axis in range(3)]
            counts[semantic] = len(changed)
        for i in subtree:
            extras = doc['nodes'][i].get('extras', {})
            if 'source_sha256' in extras:
                extras['source_sha256'] = sha(target.raw)
                changed_hash_nodes.add(i)
        slot_reports.append({'slot': slot['name'], 'role': role,
                             'source_sha256': sha(target.raw), 'changed_vertex_rows': counts})

    # Undo the explicitly allowed JSON updates, then compare the entire document.
    restored = copy.deepcopy(doc)
    for index in edited_accessors:
        for key in ('min', 'max'):
            if key in old.doc['accessors'][index]:
                restored['accessors'][index][key] = old.doc['accessors'][index][key]
    for index in changed_hash_nodes:
        restored['nodes'][index]['extras']['source_sha256'] = old.doc['nodes'][index]['extras']['source_sha256']
    require(restored == old.doc, 'An unrelated environment JSON field changed')
    require(all(a == b or allowed[i] for i, (a, b) in enumerate(zip(old.binary, binary))),
            'An unrelated environment byte changed')
    raw = encode(doc, bytes(binary))
    parsed = Glb('sento_environment.glb', raw=raw)
    metadata = inherited_image_audit(old, parsed)
    destination = ROOT / 'public/models/sento_environment.glb'
    destination.write_bytes(raw)
    report = {'revision': 'human-neck-v01', 'date': '2026-12-01', 'source_revision': BASE,
              'source_sha256': sha(old.raw), 'sha256': sha(raw), 'glb_bytes': len(raw),
              'npc_slots': slot_reports, 'allowed_accessor_count': len(edited_accessors),
              'unchanged_other_binary_bytes': len(binary) - sum(allowed),
              'changed_binary_bytes': sum(a != b for a, b in zip(old.binary, binary)),
              'non_npc_payloads_and_all_images_unchanged': True,
              'all_node_transforms_unchanged': True, 'all_topology_and_uvs_unchanged': True,
              'only_npc_ranges_and_source_hashes_changed_in_json': True,
              'metadata': metadata,
              'verification_boundary': 'Offline exact-payload integration audit; no normal-input play or GPU measurement.'}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'environment-audit.json').write_text(json.dumps(report, indent=2) + '\n')
    print('Integrated seven NPC neck corrections; preserved all unrelated environment payloads.')


if __name__ == '__main__':
    integrate()
