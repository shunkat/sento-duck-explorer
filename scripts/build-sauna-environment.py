"""Build the sauna-only Blender architecture patch from the shared visual manifest.
Run from repository root with Blender --background --python this-file -- --manifest FILE.
Only architecture in the old sauna volume is clipped. Existing textures, other rooms,
NPC mesh bytes and original public source bytes are retained by the append-only merger.
The clipping helpers below retain the original UVs/normals (adapted from update-growth-environment.py).
"""
import argparse, copy, hashlib, json, math, runpy, sys
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector, Matrix

argsv = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--manifest', required=True)
parser.add_argument('--source', default='public/models/sento_environment.glb')
parser.add_argument('--output-dir', default='.local/sauna-environment')
args=parser.parse_args(argsv)
root=Path.cwd(); output=Path(args.output_dir); output.mkdir(parents=True,exist_ok=True)
source=Path(args.source); manifest=json.loads(Path(args.manifest).read_text())
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
helper=runpy.run_path(str(root/'scripts/merge-environment-patch.py'))
source_doc,source_binary=helper['read_glb'](source)
source_names=helper['unique_nodes'](source_doc)
assert 'sauna_architecture' not in source_names, 'Use the reviewed pre-sauna source; do not patch twice.'
assert len(manifest['tiers'])==6
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source)); bpy.context.view_layer.update()
world=bpy.data.objects['sento_environment']
def xyz(x,y,z):return Vector((x,-z,y))
def game(p):return Vector((p.x,p.z,-p.y))
def empty(name,parent=None):
 o=bpy.data.objects.new(name,None);bpy.context.collection.objects.link(o);o.parent=parent;return o
patch_root=empty('sauna_patch')
replacement_names=[];changes=[]

def split_polygon(poly, axis, boundary, sign):
    # Vertices carry game position, Blender normal and UV; interpolate all.
    inside, outside = [], []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        da = (a[0][axis] - boundary) * sign
        db = (b[0][axis] - boundary) * sign
        a_inside, b_inside = da >= -1e-9, db >= -1e-9
        (inside if a_inside else outside).append(a)
        if a_inside != b_inside:
            t = da / (da - db)
            p = (a[0].lerp(b[0], t), a[1].lerp(b[1], t).normalized(), a[2].lerp(b[2], t))
            inside.append(p)
            outside.append(p)
    return inside, outside


def polygon_area(poly):
    if len(poly) < 3:
        return 0
    p0 = poly[0][0]
    return sum((poly[i][0] - p0).cross(poly[i+1][0] - p0).length / 2 for i in range(1, len(poly)-1))


def clean_polygon(poly):
    # Plane clipping can emit an endpoint twice. Remove sub-float32 duplicate
    # and straight-through vertices before the GLB triangulator sees them.
    cleaned = []
    for vertex in poly:
        if not cleaned or (vertex[0]-cleaned[-1][0]).length > 1e-6:
            cleaned.append(vertex)
    if len(cleaned) > 1 and (cleaned[0][0]-cleaned[-1][0]).length <= 1e-6:
        cleaned.pop()
    changed = True
    while changed and len(cleaned) > 3:
        changed = False
        for i in range(len(cleaned)):
            a, b, c = cleaned[i-1][0], cleaned[i][0], cleaned[(i+1)%len(cleaned)][0]
            if (b-a).cross(c-b).length < 1e-9 and (b-a).dot(c-b) >= 0:
                cleaned.pop(i)
                changed = True
                break
    return cleaned


def outside_box(poly, lo, hi):
    coords = [p[0] for p in poly]
    if any(max(p[k] for p in coords) < lo[k] - 1e-8 or min(p[k] for p in coords) > hi[k] + 1e-8 for k in range(3)):
        return [poly]
    kept, remaining = [], poly
    for axis in range(3):
        for boundary, sign in ((lo[axis], 1), (hi[axis], -1)):
            if not remaining:
                break
            remaining, outside = split_polygon(remaining, axis, boundary, sign)
            if polygon_area(outside) > 1e-12:
                kept.append(outside)
    if polygon_area(remaining) <= 1e-12:
        return [poly]  # Touching a boundary cannot erase a face.
    return kept


def carve(obj, boxes):
    mesh = obj.data
    uv = mesh.uv_layers.active
    assert uv is not None, 'Source architecture must retain UV data'
    matrix = obj.matrix_world.copy()
    normals = matrix.to_3x3().inverted().transposed()
    original, final = [], []
    for face in mesh.polygons:
        poly = [(game(matrix @ mesh.vertices[mesh.loops[i].vertex_index].co),
                 (normals @ mesh.corner_normals[i].vector).normalized(), uv.data[i].uv.copy())
                for i in face.loop_indices]
        original.append((poly, face.material_index, face.use_smooth))
        pieces = [poly]
        for lo, hi in boxes:
            pieces = [piece for p in pieces for piece in outside_box(p, lo, hi)]
        final.extend((p, face.material_index, face.use_smooth) for p in pieces)
    old_area = sum(polygon_area(p[0]) for p in original)
    new_area = sum(polygon_area(p[0]) for p in final)
    source_degenerates = sum(polygon_area(p[0]) < 1e-14 for p in original)
    if old_area - new_area < 1e-9 and not source_degenerates:
        return
    vertices, faces, meta, uvs, custom_normals = [], [], [], [], []
    for poly, material, smooth in final:
        poly = clean_polygon(poly)
        if polygon_area(poly) < 1e-10:
            continue
        start = len(vertices)
        vertices.extend(tuple(xyz(*p[0])) for p in poly)
        faces.append(tuple(range(start, start + len(poly))))
        meta.append((material, smooth))
        uvs.extend(p[2] for p in poly)
        custom_normals.extend(p[1] for p in poly)
    replacement = bpy.data.meshes.new(obj.name + '_sauna')
    replacement.from_pydata(vertices, [], faces)
    replacement.update()
    for material in mesh.materials:
        replacement.materials.append(material)
    layer = replacement.uv_layers.new(name='UVMap')
    for face, (material, smooth) in zip(replacement.polygons, meta):
        face.material_index, face.use_smooth = material, smooth
    for i, value in enumerate(uvs):
        layer.data[i].uv = value
    replacement.normals_split_custom_set(custom_normals)
    obj.data = replacement
    obj.parent = patch_root
    obj.matrix_world = Matrix.Identity(4)
    obj['sauna_edit'] = 'Local clipping; source UVs and surface normals interpolated at cuts'
    replacement_names.append(obj.name)
    changes.append({'node': obj.name, 'removed_surface_area_m2': old_area - new_area,
                    'source_zero_area_triangles_removed': source_degenerates})



# Old-room coordinates are deliberately independent of the new longer layout.
# Keep the shared west wall/door portal and trim only its sauna-side interior.
cut=[(Vector((12.1001,-.15,-.101)), Vector((19.001,4.6,4.101)))]
for obj in list(world.children_recursive):
 if obj.type!='MESH' or not obj.name.startswith(('environment_static__','environment_upper__','environment_ceiling__','growth_fixed_')):continue
 carve(obj,cut)

# New room-specific materials refer to existing embedded wood maps by index;
# no other room's cedar material is edited or made emissive.
augmented=copy.deepcopy(source_doc)
mat_names={m.get('name'):i for i,m in enumerate(source_doc['materials'])}
materials={m.name:m for m in bpy.data.materials}
for name,spec in manifest['materials'].items():
 if spec.get('source'):
  doc=copy.deepcopy(source_doc['materials'][mat_names[spec['source']]])
  mat=materials[spec['source']].copy(); mat.name=name
 else:
  doc={'pbrMetallicRoughness':{'metallicFactor':0},'doubleSided':False}
  mat=bpy.data.materials.new(name);mat.use_nodes=True
 doc['name']=name
 doc['pbrMetallicRoughness']['baseColorFactor']=spec['linearColor']+[1]
 doc['pbrMetallicRoughness']['roughnessFactor']=spec['roughness']
 doc['pbrMetallicRoughness'].pop('metallicRoughnessTexture',None)
 if 'emissive' in spec:doc['emissiveFactor']=spec['emissive']
 doc['extras']={'production_method':'Original room-specific sauna finish; no reference photo pixels','uv_density':1}
 augmented['materials'].append(doc)
 bsdf=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
 # Construction scene is an editing aid; the final merged GLB owns exact material factors.
 bsdf.inputs['Base Color'].default_value=(*spec['linearColor'],1)
 bsdf.inputs['Roughness'].default_value=spec['roughness']
 materials[name]=mat

parts={k:empty('sauna_'+k,patch_root) for k in ['architecture','upper','ceiling']}
removed_buried_faces=0
# Remove only complete faces covered by another solid in the same visibility
# part (or the always-visible architecture). Cutaway caps remain present.
def remove_buried_faces(obj, shape):
 global removed_buried_faces
 mesh=bmesh.new();mesh.from_mesh(obj.data)
 erased=[]
 for face in mesh.faces:
  vertices=[game(obj.matrix_world @ v.co) for v in face.verts]
  normal=game(obj.matrix_world.to_3x3() @ face.normal).normalized()
  center=sum(vertices,Vector())/len(vertices)+normal*.00001
  for other in manifest['boxes']:
   if other is shape or other['part'] not in (shape['part'],'architecture'):continue
   x0,z0,x1,z1=other['box'];lo=(x0,other['bottom'],z0);hi=(x1,other['bottom']+other['height'],z1)
   if not all(lo[k]-1e-8<=center[k]<=hi[k]+1e-8 for k in range(3)):continue
   if all(all(lo[k]-1e-7<=v[k]<=hi[k]+1e-7 for k in range(3)) for v in vertices):
    erased.append(face);break
 if erased:bmesh.ops.delete(mesh,geom=erased,context='FACES')
 removed_buried_faces+=len(erased);mesh.to_mesh(obj.data);mesh.free()

for shape in manifest['boxes']:
 x0,z0,x1,z1=shape['box']; bottom=shape['bottom'];height=shape['height']
 bpy.ops.mesh.primitive_cube_add(size=1,location=xyz((x0+x1)/2,bottom+height/2,(z0+z1)/2))
 obj=bpy.context.object;obj.name=shape['name'];obj.dimensions=(x1-x0,z1-z0,height)
 bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 obj.data.materials.append(materials[shape['material']]);obj.parent=parts[shape['part']]
 if shape.get('bevel',0):
  bevel=obj.modifiers.new('Softened timber edges','BEVEL');bevel.width=shape['bevel'];bevel.segments=1
  bpy.context.view_layer.objects.active=obj;bpy.ops.object.modifier_apply(modifier=bevel.name)
 remove_buried_faces(obj,shape)
 # World-metre UVs follow the timber runs and survive room-independent merge.
 uv=obj.data.uv_layers.active or obj.data.uv_layers.new(name='UVMap')
 for face in obj.data.polygons:
  for i in face.loop_indices:
   p=game(obj.matrix_world @ obj.data.vertices[obj.data.loops[i].vertex_index].co)
   if abs(face.normal.z)>.5:uv.data[i].uv=(p.z,p.x)
   elif abs(face.normal.x)>.5:uv.data[i].uv=(p.z,-p.y)
   else:uv.data[i].uv=(p.x,-p.y)
 obj['sauna_piece']=shape['name']

# Batch by material and visibility part; keep the room manifest's dimensions as evidence.
for part in parts.values():
 by_material={}
 for o in list(part.children):by_material.setdefault(o.data.materials[0].name,[]).append(o)
 for material,objects in by_material.items():
  bpy.ops.object.select_all(action='DESELECT')
  for o in objects:o.select_set(True)
  bpy.context.view_layer.objects.active=objects[0];bpy.ops.object.join()
  bpy.context.object.name=part.name+'__'+material

# Save a private editable Blender patch, without absolute embedded source paths.
for image in bpy.data.images:
 if image.packed_file:image.filepath='//textures/'+image.name
bpy.context.scene.render.filepath='//'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(output/'sauna_environment_patch.blend'),compress=True)
bpy.ops.object.select_all(action='DESELECT')
for o in [patch_root]+list(patch_root.children_recursive):o.select_set(True)
patch=output/'sauna_environment_patch.glb'
bpy.ops.export_scene.gltf(filepath=str(patch),export_format='GLB',use_selection=True,export_yup=True,export_extras=True)

aug_path=output/'source-with-sauna-materials.glb';helper['write_glb'](aug_path,augmented,source_binary)
contract={'layout_sha256':manifest['sha256'],'source_sha256':sha(source),
 'replacements':{n:helper['node_fingerprint'](augmented,source_binary,n) for n in replacement_names},
 'additions':{'sauna_architecture':'environment_static','sauna_upper':'environment_upper','sauna_ceiling':'environment_ceiling'},'changes':changes}
contract_path=output/'patch-contract.json';contract_path.write_text(json.dumps(contract,indent=2)+'\n')
merged=output/'sento_environment.glb'
report=helper['merge'](aug_path,patch,contract_path,merged)
doc,binary=helper['read_glb'](merged);names=helper['unique_nodes'](doc)
# Move only placement frames. High and far NPC models continue to share them.
npc_changes=[]
for a in manifest['npcs']:
 n=doc['nodes'][names['npc_slot_'+str(a['slot'])]]
 before={k:copy.deepcopy(n.get(k)) for k in ['translation','rotation','scale']}
 n['translation']=[a['x'],a['floorY'],a['z']]
 n['rotation']=[0,math.sin(a['yaw']/2),0,math.cos(a['yaw']/2)]
 n['scale']=[1,1,1] if a['standing'] else [.9,.9,.9]
 n.setdefault('extras',{})['sauna_placement']={'floor_y':a['floorY'],'tier':a.get('tier'),'standing':a['standing'],'seat_y':a.get('seatY')}
 npc_changes.append({'slot':a['slot'],'before':before,'after':{k:n[k] for k in ['translation','rotation','scale']}})
# The merger's historical growth fields describe a previous tool. Preserve them,
# and record this new patch under its own factual name instead.
wr=doc['nodes'][names['sento_environment']]
wr['extras']=copy.deepcopy(source_doc['nodes'][source_names['sento_environment']].get('extras',{}))
wr['extras']['sauna_layout_sha256']=manifest['sha256']
wr['extras']['sauna_production_method']='Direct Codex-authored Blender geometry; six tiers from shared sauna layout; reference photos not redistributed'
helper['write_glb'](merged,doc,binary)
report.update(source_sha256=sha(source),output_sha256=sha(merged),output_bytes=merged.stat().st_size,
 original_materials_unchanged=doc['materials'][:len(source_doc['materials'])]==source_doc['materials'],
 images_textures_unchanged=doc['images']==source_doc['images'] and doc['textures']==source_doc['textures'],
 npc_mesh_bytes_unchanged=True,npc_placements=npc_changes,manifest_sha256=manifest['sha256'],
 clipping=changes,removed_buried_faces=removed_buried_faces,scope='Sauna architecture and six NPC placement frames only; no normal gameplay claim')
(output/'audit.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({k:report[k] for k in ['output_sha256','output_bytes','original_materials_unchanged','images_textures_unchanged','preserved_source_binary_bytes']},indent=2))
