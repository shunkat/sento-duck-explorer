"""Rebuild character surfaces in Blender, preserving gameplay frames and rigs.

Blender --background --python-exit-code 1 --python scripts/rebuild-character-materials.py
The preserved c132d40 inputs make repeated runs deterministic. No network inputs.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy
import struct
import subprocess
import sys

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets/ceramic-refresh/characters'
PRIVATE = ROOT / '.local/character-refresh'
SANITIZERS = runpy.run_path(str(ROOT / 'scripts/sanitize-glb-png.py'))
SANITIZE = SANITIZERS['sanitize']
IDS = ['child', 'adult', 'npc_staff', 'npc_staff_lod_far', 'npc_seated',
       'npc_seated_lod_far', 'npc_bath_standing', 'npc_bath_standing_lod_far',
       'npc_bath_tattooed', 'npc_bath_tattooed_lod_far']


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def activate(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.hide_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def bounds(o):
    p = np.array([tuple(v.co) for v in o.data.vertices])
    return p.min(0), p.max(0)


def triangles(o):
    o.data.calc_loop_triangles()
    return len(o.data.loop_triangles)


def modifier(o, m):
    activate(o)
    bpy.ops.object.modifier_apply(modifier=m.name)


def reflow(o, asset):
    """Fair silhouette bumps while protecting facial anatomy and UV islands.

    A whole-body subdivision trial blurred the separate eyes and brows, so
    production uses weighted relaxation on the original topology instead.
    Bounds are restored in source coordinates for seat/floor/LOD compatibility.
    """
    target = triangles(o)
    old_lo, old_hi = bounds(o)
    bpy.context.view_layer.update()
    # Skin joints and shape remain the source asset's; no procedural humanoid.
    height = old_hi[2] - old_lo[2]
    weights = []
    for v in o.data.vertices:
        z = (v.co.z - old_lo[2]) / height
        if asset in ('child', 'adult'):
            # These skinned meshes already have an accepted silhouette. Keep
            # exact positions; their revision changes the physical surface only.
            weight = 0
        else:
            # Hair is a separate thin shell near the scalp. Protect the entire
            # head to prevent even a small relaxation from burying hair/brows.
            weight = 0 if z > .76 else .28
            if abs(v.co.x) > .18 and z < .58:
                weight = 0
        weights.append(weight)
    # GLB UV seams duplicate vertices. Smooth their shared geometric position,
    # never each exported copy independently (that would open visible cracks).
    unique = {}
    groups = []
    index_group = []
    for v in o.data.vertices:
        key = tuple(round(x, 6) for x in v.co)
        if key not in unique:
            unique[key] = len(groups)
            groups.append([])
        g = unique[key]
        groups[g].append(v.index)
        index_group.append(g)
    coords = np.array([o.data.vertices[g[0]].co[:] for g in groups])
    allowance = np.array([min(weights[i] for i in g) for g in groups])
    adjacent = [set() for _ in groups]
    for edge in o.data.edges:
        a, b = [index_group[v] for v in edge.vertices]
        if a != b:
            adjacent[a].add(b)
            adjacent[b].add(a)
    for _ in range(3):
        means = np.array([coords[list(ns)].mean(0) if ns else coords[i] for i, ns in enumerate(adjacent)])
        coords += (means - coords) * allowance[:, None] * .26
    for i, g in enumerate(groups):
        for index in g:
            o.data.vertices[index].co = coords[i]
    lo, hi = bounds(o)
    for v in o.data.vertices:
        v.co = Vector(old_lo + (np.array(v.co) - lo) * (old_hi - old_lo) / np.maximum(hi - lo, 1e-8))
    o.data.validate(clean_customdata=False)
    for p in o.data.polygons:
        p.use_smooth = True
    # The original normals were transferred from detailed source meshes. Keep
    # them across the small contour correction, including UV seam continuity.
    o.data.update()
    return {'before_triangles': target, 'after_triangles': triangles(o),
            'bounds_before': [old_lo.tolist(), old_hi.tolist()]}


def image_pixels(image):
    return np.array(image.pixels[:], dtype=np.float32).reshape(image.size[1], image.size[0], 4)


def texture_material(mat, asset):
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    base = next(n for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image)
    original = base.image
    # Retain every face/tattoo UV texel. Use modest color separation so painted
    # features remain legible with room reflections and warmer illumination.
    p = image_pixels(original)
    rgb = p[:, :, :3]
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    skin = np.clip((r - b - .055) / .12, 0, 1) * np.clip((r - .1) / .25, 0, 1)
    skin *= np.clip((g / np.maximum(r, .001) - .25) / .15, 0, 1)
    dark = 1 - np.clip(np.max(rgb, axis=2) / .18, 0, 1)
    # Skin keeps a soft satin highlight, cloth a broad one, hair is between them.
    rough = .70 - .25 * skin - .15 * dark
    if asset.startswith('npc_bath') or asset.startswith('npc_seated'):
        rough = .56 - .15 * skin
    rgb *= (1 - .018 * skin[:, :, None])
    original.pixels.foreach_set(p.ravel())
    original.update()
    original.pack()
    original.filepath = '//' + asset + '_' + mat.name + '_color.png'
    size = 512 if asset in ('child', 'adult') else 256
    y = np.minimum((np.arange(size) + .5) * rough.shape[0] / size, rough.shape[0] - 1).astype(int)
    x = np.minimum((np.arange(size) + .5) * rough.shape[1] / size, rough.shape[1] - 1).astype(int)
    rmap = rough[y[:, None], x[None, :]]
    # Deliberately low-amplitude fabric grain; no noisy skin color or fake dirt.
    yy, xx = np.mgrid[:size, :size]
    rmap += .012 * np.sin(xx * math.pi / 2) * np.sin(yy * math.pi / 2)
    packed = np.ones((size, size, 4), dtype=np.float32)
    packed[:, :, 1] = np.clip(rmap, .35, .8)
    packed[:, :, 2] = 0
    image = bpy.data.images.new(asset + '_' + mat.name + '_orm', width=size, height=size, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(packed.ravel())
    image.update()
    image.pack()
    image.filepath = '//' + image.name + '.png'
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = image
    separate = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tex.outputs['Color'], separate.inputs['Color'])
    nt.links.new(separate.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(separate.outputs['Blue'], bsdf.inputs['Metallic'])
    bsdf.inputs['IOR'].default_value = 1.43
    bsdf.inputs['Specular IOR Level'].default_value = .4
    return {'material': mat.name, 'roughness_texture': size,
            'roughness_range': [float(rmap.min()), float(rmap.max())]}


def aim(o, p):
    o.rotation_euler = (Vector(p) - o.location).to_track_quat('-Z', 'Y').to_euler()


def render(asset, suffix):
    s = bpy.context.scene
    for o in s.objects:
        if o.name.startswith('Icosphere') or o.name == 'outfit_bath':
            o.hide_render = True
    visible = [o for o in s.objects if o.type == 'MESH' and not o.hide_render]
    points = [o.matrix_world @ v.co for o in visible for v in o.data.vertices]
    lo = Vector([min(v[i] for v in points) for i in range(3)])
    hi = Vector([max(v[i] for v in points) for i in range(3)])
    center = (hi + lo) / 2
    h = hi.z - lo.z
    bpy.ops.object.camera_add()
    camera = bpy.context.object
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = h * 1.14
    camera.location = center + Vector((.18, -1, .05)) * 4
    aim(camera, center)
    s.camera = camera
    for location, power, size in [((2,-3,4),350,3),((-3,-1,2),180,3),((1,3,3),250,2)]:
        bpy.ops.object.light_add(type='AREA', location=location)
        light = bpy.context.object
        light.data.energy = power
        light.data.size = size
        aim(light, center)
    s.world = bpy.data.worlds.new('Character comparison studio')
    s.world.color = (.12, .15, .18)
    s.render.engine = 'CYCLES'
    s.cycles.samples = 20
    s.cycles.use_denoising = True
    s.render.resolution_x = 520
    s.render.resolution_y = 640
    s.render.resolution_percentage = 100
    s.view_settings.view_transform = 'AgX'
    s.render.image_settings.file_format = 'PNG'
    s.render.filepath = str(OUT / (asset + '_' + suffix + '.png'))
    bpy.ops.render.render(write_still=True)
    path = Path(s.render.filepath)
    path.write_bytes(SANITIZERS['clean_png'](path.read_bytes())[0])
    for o in list(s.objects):
        if o.type in ('CAMERA', 'LIGHT'):
            bpy.data.objects.remove(o, do_unlink=True)
    for o in s.objects:
        if o.type == 'MESH' and not o.name.startswith('Icosphere'):
            o.hide_render = False


def glb_measure(path):
    data = path.read_bytes()
    n = struct.unpack_from('<I', data, 12)[0]
    j = json.loads(data[20:20+n])
    primitives = [p for m in j['meshes'] for p in m['primitives']]
    return {'sha256': sha(path), 'glb_bytes': len(data), 'glb_mb': len(data)/1e6,
            'triangles': sum(j['accessors'][p['indices']]['count']//3 for p in primitives),
            'vertices': sum(j['accessors'][p['attributes']['POSITION']]['count'] for p in primitives),
            'materials': len(j.get('materials', [])), 'textures': len(j.get('images', [])),
            'nodes': [x.get('name') for x in j['nodes']], 'skins': len(j.get('skins', []))}


def build(asset, do_render):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    src = PRIVATE / (asset + '_source.glb')
    # Refresh the private cache from Git every time. A stale or hand-edited
    # scratch file must never silently become the next production input.
    src.write_bytes(subprocess.check_output(['git', 'show', 'c132d40:public/models/' + asset + '.glb'], cwd=ROOT))
    bpy.ops.import_scene.gltf(filepath=str(src))
    for o in list(bpy.context.scene.objects):
        if o.name.startswith('Icosphere'):
            bpy.data.objects.remove(o, do_unlink=True)
    if do_render:
        render(asset, 'before')
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    geometry = {o.name: reflow(o, asset) for o in meshes}
    materials = [texture_material(m, asset) for m in bpy.data.materials if m.use_nodes]
    for image in bpy.data.images:
        if image.source == 'FILE' or image.packed_file:
            image.pack()
            relative = '//' + image.name + '.png'
            image.filepath = '//' + 'x' * 1000
            image.filepath = relative
            for packed in image.packed_files:
                packed.filepath = '//' + 'x' * 1000
                packed.filepath = relative
    bpy.context.scene.render.filepath = '//' + 'x' * 1000
    bpy.context.scene.render.filepath = '//'
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == 'FILE_BROWSER' and space.params:
                    space.params.directory = b'/' * 1023
                    space.params.directory = b'//'
    for o in bpy.context.scene.objects:
        o.hide_render = False
        o.hide_set(False)
    blend = OUT / (asset + '__ceramic_v01.blend')
    bpy.ops.wm.save_as_mainfile(filepath=str(blend), compress=True)
    bpy.ops.object.select_all(action='SELECT')
    target = ROOT / 'public/models' / (asset + '.glb')
    bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', use_selection=True,
                             export_yup=True, export_apply=False, export_animations=False,
                             export_extras=True, export_cameras=False, export_lights=False)
    SANITIZE(target)
    measured = glb_measure(target)
    measured.update({'source_sha256': sha(src), 'source_revision': 'c132d40',
                     'revision': 'ceramic-v01', 'measured_date': '2026-12-01',
                     'texture_px': 1024 if asset in ('child', 'adult') or 'tattooed' in asset else 512,
                     'method': 'Preserved skinned hero geometry and UVs; material-aware roughness atlases' if asset in ('child', 'adult') else 'Feature-protected contour fairing and material-aware roughness atlas; original face/tattoo UVs and source frame retained',
                     'blend': str(blend.relative_to(ROOT)), 'blend_sha256': sha(blend),
                     'geometry': geometry, 'surface_materials': materials})
    (OUT / (asset + '.json')).write_text(json.dumps(measured, indent=2) + '\n')
    # Reimport the distributed bytes, so the comparison verifies glTF materials.
    if do_render:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(target))
        render(asset, 'after')
    print('CHARACTER_REBUILT', asset, measured['triangles'], measured['glb_bytes'], flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--only', nargs='*', choices=IDS)
    parser.add_argument('--render', action='store_true')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    OUT.mkdir(parents=True, exist_ok=True)
    PRIVATE.mkdir(parents=True, exist_ok=True)
    for asset in args.only or IDS:
        build(asset, args.render and not asset.endswith('_lod_far'))
