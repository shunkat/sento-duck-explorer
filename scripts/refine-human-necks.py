"""Locally narrow the existing NPC necks; retain faces, textures and topology.

Blender --background --python-exit-code 1 --python scripts/refine-human-necks.py -- --render
Uses fixed ceramic-release GLBs, so reruns never compound the correction.
"""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import struct
import subprocess
import sys

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/human-neck'
PRIVATE = ROOT / '.local/neck-inspect'
BASE = '39b55e0'
HELP = runpy.run_path(str(ROOT / 'scripts/replace-background-npcs.py'))
Glb = HELP['Glb']
clean_png = runpy.run_path(str(ROOT / 'scripts/sanitize-glb-png.py'))['clean_png']
# Absolute glTF coordinates shared by both LODs. (shoulder, neck, jaw, depth center)
PROFILES = {
    'npc_bath_standing': (1.19, 1.285, 1.365, -.035),
    'npc_bath_tattooed': (1.19, 1.285, 1.365, -.035),
    'npc_staff': (1.215, 1.315, 1.385, -.035),
    'npc_seated': (.91, 1.015, 1.09, .135),
}
IDS = [role + suffix for role in PROFILES for suffix in ('', '_lod_far')]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def smooth(a, b, value):
    t = np.clip((value-a)/(b-a), 0, 1)
    return t*t*(3-2*t)


def deform(points, role):
    """Smooth 3D mask protects the chin/front of the face and outer shoulders."""
    bottom, center, top, depth = PROFILES[role]
    x, y, z = points.T
    vertical = smooth(bottom, center, y) * (1-smooth(center, top, y))
    lateral = 1-smooth(.105, .195, np.abs(x))
    # Face and beard project forward of the neck. Do not pull their tips inward.
    face = 1-smooth(depth+.065, depth+.125, z)
    weight = vertical*lateral*face
    result = points.copy()
    result[:, 0] = x*(1-.34*weight)
    result[:, 2] = depth+(z-depth)*(1-.14*weight)
    return result


def corrected_normals(points, normals, role):
    # Inverse transpose of the local deformation Jacobian retains detailed
    # source normals, UV seam continuity and untouched face shading.
    epsilon = 1e-5
    columns = []
    for axis in range(3):
        offset = np.zeros_like(points)
        offset[:, axis] = epsilon
        columns.append((deform(points+offset, role)-deform(points-offset, role))/(2*epsilon))
    jacobian = np.stack(columns, axis=2)
    assert np.linalg.det(jacobian).min() > .4, 'Neck deformation folded the surface'
    changed = np.max(np.abs(deform(points, role)-points), axis=1) > 1e-10
    result = normals.copy()
    n = np.linalg.solve(jacobian[changed].transpose(0, 2, 1), normals[changed, :, None])[:, :, 0]
    result[changed] = n/np.linalg.norm(n, axis=1)[:, None]
    return result


def write_attribute(g, binary, index, rows):
    a = g.doc['accessors'][index]
    assert a['componentType'] == 5126 and a['type'] == 'VEC3'
    view = g.doc['bufferViews'][a['bufferView']]
    start = view.get('byteOffset', 0)+a.get('byteOffset', 0)
    stride = view.get('byteStride', 12)
    for i, row in enumerate(rows):
        struct.pack_into('<3f', binary, start+i*stride, *row)
    if 'min' in a:
        a['min'] = rows.min(0).astype(np.float32).tolist()
        a['max'] = rows.max(0).astype(np.float32).tolist()


def encode(doc, binary):
    data = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode()
    data += b' ' * (-len(data) % 4)
    return struct.pack('<4sII', b'glTF', 2, 28+len(data)+len(binary)) + struct.pack('<I4s', len(data), b'JSON') + data + struct.pack('<I4s', len(binary), b'BIN\0') + binary


def save_editable(asset, source, target, role):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.import_scene.gltf(filepath=str(source))
    mesh = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
    # Blender import is Z-up, forward -Y. Edit the actual imported source mesh.
    p = np.array([(v.co.x, v.co.z, -v.co.y) for v in mesh.data.vertices])
    corrected = deform(p, role)
    old_normals = np.array([(n.vector.x, n.vector.z, -n.vector.y) for n in mesh.data.corner_normals])
    corner_points = p[np.array([loop.vertex_index for loop in mesh.data.loops])]
    norms = corrected_normals(corner_points, old_normals, role)
    for vertex, co in zip(mesh.data.vertices, corrected):
        vertex.co = (co[0], -co[2], co[1])
    mesh.data.normals_split_custom_set([(n[0], -n[2], n[1]) for n in norms])
    mesh.data.update()
    # The editable master and distributed positions must describe the same surface.
    g = Glb(target)
    pp = g.accessor_rows(g.doc['meshes'][0]['primitives'][0]['attributes']['POSITION'])
    key = lambda row: tuple(round(float(x), 6) for x in row)
    assert set(map(key, pp)) == set(map(key, corrected.astype(np.float32))), 'Blend and GLB geometry differ'
    for image in bpy.data.images:
        if image.source == 'FILE' or image.packed_file:
            image.pack()
            relative = '//'+image.name+'.png'
            image.filepath = '//'+'x'*1000
            image.filepath = relative
            for packed in image.packed_files:
                packed.filepath = '//'+'x'*1000
                packed.filepath = relative
    bpy.context.scene.render.filepath = '//'+'x'*1000
    bpy.context.scene.render.filepath = '//'
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == 'FILE_BROWSER' and space.params:
                    space.params.directory = b'/'*1023
                    space.params.directory = b'//'
    blend = OUT/'blend'/(asset+'__neck_v01.blend')
    bpy.ops.wm.save_as_mainfile(filepath=str(blend), compress=True)
    return {'file': str(blend.relative_to(ROOT)), 'sha256': sha(blend.read_bytes())}


def render(asset, source, suffix, role):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    scene = bpy.context.scene
    center = Vector((0, -PROFILES[role][3], PROFILES[role][1]+.075))
    for location, power, size in [((2,-3,4),350,3),((-3,-1,2),180,3),((1,3,3),250,2)]:
        bpy.ops.object.light_add(type='AREA', location=location)
        light = bpy.context.object
        light.data.energy = power
        light.data.size = size
        light.rotation_euler = (center-light.location).to_track_quat('-Z','Y').to_euler()
    scene.world = bpy.data.worlds.new('Neck comparison studio')
    scene.world.color = (.12,.15,.18)
    bpy.ops.object.camera_add()
    camera = bpy.context.object
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = .62
    scene.camera = camera
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 20
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = 480
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'AgX'
    scene.render.image_settings.file_format = 'PNG'
    for view, direction in [('front',(0,-1,.015)),('side',(1,-.08,.015)),('back',(.2,1,.02))]:
        camera.location = center+Vector(direction).normalized()*4
        camera.rotation_euler = (center-camera.location).to_track_quat('-Z','Y').to_euler()
        path = OUT/'quality'/f'{asset}_{view}_{suffix}.png'
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        path.write_bytes(clean_png(path.read_bytes())[0])


def build(asset, do_render):
    role = asset.removesuffix('_lod_far')
    raw = subprocess.check_output(['git','show',BASE+':public/models/'+asset+'.glb'], cwd=ROOT)
    source = PRIVATE/(asset+'_before.glb')
    source.write_bytes(raw)
    g = Glb(source)
    primitive = g.doc['meshes'][0]['primitives'][0]
    attributes = primitive['attributes']
    p = np.array(g.accessor_rows(attributes['POSITION']))
    n = np.array(g.accessor_rows(attributes['NORMAL']))
    updated = deform(p, role)
    normals = corrected_normals(p, n, role)
    assert np.allclose(updated.min(0),p.min(0),atol=1e-7) and np.allclose(updated.max(0),p.max(0),atol=1e-7)
    assert np.array_equal(updated[:,1],p[:,1])
    binary = bytearray(g.binary)
    write_attribute(g,binary,attributes['POSITION'],updated)
    write_attribute(g,binary,attributes['NORMAL'],normals)
    target = ROOT/'public/models'/(asset+'.glb')
    target.write_bytes(encode(g.doc,binary))
    result = Glb(target)
    allowed = {g.doc['accessors'][attributes[k]]['bufferView'] for k in ('POSITION','NORMAL')}
    for i in range(len(g.doc['bufferViews'])):
        if i not in allowed:
            assert g.view_bytes(i) == result.view_bytes(i), 'Non-neck payload changed'
    HELP['metadata_audit'](result)
    changed = np.max(np.abs(updated-p),axis=1)>1e-10
    band = np.abs(p[:,1]-PROFILES[role][1])<.015
    report = {'asset':asset, 'source_revision':BASE, 'source_sha256':sha(raw),
              'sha256':sha(target.read_bytes()), 'glb_bytes':target.stat().st_size,
              'changed_vertices':int(changed.sum()), 'vertices':len(p),
              'triangles':g.doc['accessors'][primitive['indices']]['count']//3,
              'max_displacement_m':float(np.linalg.norm(updated-p,axis=1).max()),
              'neck_band_width_before_m':float(np.ptp(p[band,0])),
              'neck_band_width_after_m':float(np.ptp(updated[band,0])),
              'bounds_preserved':True, 'non_geometry_payloads_identical':True,
              'profile':PROFILES[role], 'blend':save_editable(asset,source,target,role)}
    (OUT/'quality'/(asset+'.json')).write_text(json.dumps(report,indent=2)+'\n')
    if do_render:
        render(asset,source,'before',role)
        render(asset,target,'after',role)
    print('NECK_REFINED',json.dumps(report),flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--only',nargs='*',choices=IDS)
    parser.add_argument('--render',action='store_true')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    for path in [OUT/'blend',OUT/'quality',PRIVATE]:
        path.mkdir(parents=True,exist_ok=True)
    for asset in args.only or IDS:
        build(asset,args.render)
