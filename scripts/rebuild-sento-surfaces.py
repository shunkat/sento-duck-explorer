"""Re-author the complete environment's surface library in Blender.

Run: Blender -b --python-exit-code 1 --python scripts/rebuild-sento-surfaces.py
Original layout, collision envelopes, transforms, door and visibility groups are
retained. Tiles are authored as calibrated diffuse/normal/roughness maps; the
mural is kiln-glazed ceramic with recessed mortar, not a flat paper poster.
"""
import bpy
import numpy as np
import math, json, hashlib, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT/'assets/ceramic-refresh/environment'
TEX = OUT/'textures'
SOURCE = ROOT/'assets/sento_environment/blend/sento_environment__v05.glb'
OUT.mkdir(parents=True, exist_ok=True); TEX.mkdir(exist_ok=True)
SHA = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
marker=ROOT/'assets/ceramic-refresh/characters/complete.json'
if not marker.exists():
    raise RuntimeError('Build the finalized character set before the environment.')
for asset, expected in json.loads(marker.read_text())['models'].items():
    if SHA(ROOT/'public/models'/f'{asset}.glb') != expected:
        raise RuntimeError('Character completion record is stale: '+asset)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(SOURCE))
original_objects = {o.name: {'parent': o.parent.name if o.parent else None,
    'matrix': [float(v) for row in o.matrix_local for v in row],
    'vertices': len(o.data.vertices) if o.type=='MESH' else 0} for o in bpy.data.objects}


def image(name, data, color=False):
    h,w = data.shape[:2]
    pixels = np.ones((h,w,4),dtype=np.float32)
    pixels[:,:,:3] = data[:,:,None] if data.ndim==2 else data[:,:,:3]
    img=bpy.data.images.new(name,width=w,height=h,alpha=False)
    img.colorspace_settings.name='sRGB' if color else 'Non-Color'
    img.pixels.foreach_set(pixels.ravel())
    img.filepath_raw=str(TEX/(name+'.png')); img.file_format='PNG'; img.save(); img.pack()
    return img


def tile_maps(name, w, h, nx, ny, palette=None, source=None, floor=False):
    y,x=np.mgrid[0:h,0:w].astype(np.float32)
    u=(x+.5)/w*nx; v=(y+.5)/h*ny
    cx=np.floor(u); cy=np.floor(v)
    ex=np.minimum(u%1,1-u%1); ey=np.minimum(v%1,1-v%1)
    edge=np.minimum(ex,ey)
    # 2 mm recessed mortar, rounded shoulders, gently undulating fired glaze.
    mortar=.011 if source is not None else .013
    t=np.clip((edge-mortar)/.033,0,1); bevel=t*t*(3-2*t)
    phase=cx*12.9898+cy*78.233
    random=np.mod(np.sin(phase)*43758.5453,1)
    undulate=np.sin(u*6.283)*np.sin(v*6.283)
    pores=(np.sin(x*.61+y*.47)+np.sin(x*.19-y*.83))*.5
    height=bevel*(1+undulate*.035+pores*.005)
    dy,dx=np.gradient(height)
    # The normal describes the rounded 1.2 mm shoulder of a 15 cm tile.
    pitch = .155 if source is not None else (.5 if floor else .25)
    relief = .0012 if source is not None else .002
    strength=(w/nx)*(relief/pitch)
    normal=np.stack((-dx*strength,-dy*strength,np.ones_like(dx)),axis=-1)
    normal/=np.linalg.norm(normal,axis=-1,keepdims=True)
    normal=normal*.5+.5
    rough=np.clip((.57 if floor else .245)+(random-.5)*.065+pores*.018,0,1)
    rough=rough*bevel+(.86+pores*.025)*(1-bevel)
    if source is None:
        c=np.array(palette,dtype=np.float32)
        base=c[None,None,:]*(1+(random[:,:,None]-.5)*.07+pores[:,:,None]*.007)
    else:
        # Blender image pixel arrays are scene-linear for sRGB image sources.
        src=bpy.data.images.load(str(source),check_existing=True)
        src.scale(w,h); base=np.array(src.pixels[:],dtype=np.float32).reshape(h,w,4)[:,:,:3]
        base*=1+(random[:,:,None]-.5)*.045
    grout=np.array([.40,.43,.40] if floor else [.66,.65,.59],dtype=np.float32)
    base=base*bevel[:,:,None]+grout[None,None,:]*(1-bevel[:,:,None])
    return image(name+'_color',np.clip(base,0,1),True),image(name+'_normal',normal),image(name+'_rough',rough)


def noise_normal(name,kind,size=256):
    y,x=np.mgrid[0:size,0:size].astype(np.float32)
    u=x/size*2*math.pi; v=y/size*2*math.pi
    if kind=='cloth': height=(np.sin(u*32)*np.cos(v*32)*.55+np.sin(u*64)*.11)
    elif kind=='stone': height=np.sin(u*13+np.sin(v*7))*.3+np.sin(v*19+np.cos(u*11))*.25+np.sin(u*41-v*37)*.1
    elif kind=='brush':height=np.sin(v*97+np.sin(u*3))*.18+np.sin(v*113)*.08
    else: height=np.sin(u*17+np.sin(v*23))*.17+np.cos(v*43+np.sin(u*19))*.10
    dy,dx=np.gradient(height)
    normal=np.stack((-dx*.22,-dy*.22,np.ones_like(dx)),axis=-1)
    normal/=np.linalg.norm(normal,axis=-1,keepdims=True)
    return image(name,normal*.5+.5)


def principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')


def texture(mat,img,socket,normal=False,strength=1):
    nt=mat.node_tree; bs=principled(mat)
    for l in list(bs.inputs[socket].links):nt.links.remove(l)
    t=nt.nodes.new('ShaderNodeTexImage');t.image=img;t.label=img.name
    if normal:
        n=nt.nodes.new('ShaderNodeNormalMap');n.inputs['Strength'].default_value=strength
        nt.links.new(t.outputs['Color'],n.inputs['Color']);nt.links.new(n.outputs['Normal'],bs.inputs[socket])
    else:nt.links.new(t.outputs['Color'],bs.inputs[socket])
    return t


glaze_maps = None
for name,palette,floor in [('ceramic_cream',[.91,.89,.79],False),('ceramic_teal',[.27,.56,.51],False),('bath_floor',[.73,.78,.70],True)]:
    maps=tile_maps(name,512,512,4,4,palette,floor=floor)
    if not floor:
        if glaze_maps is None:glaze_maps=maps[1:]
        else:maps=(maps[0],*glaze_maps)
    mat=bpy.data.materials[name];bs=principled(mat)
    bs.inputs['Metallic'].default_value=0
    for img,sock in zip(maps,['Base Color','Normal','Roughness']):texture(mat,img,sock,normal=sock=='Normal')
    bs.inputs['Coat Weight'].default_value=.22 if not floor else .08
    bs.inputs['Coat Roughness'].default_value=.18
    mat['surface_revision']='ceramic-refresh-v1';mat['tile_pitch_m']=.25 if not floor else .5

mural=bpy.data.materials['fuji_mural']
maps=tile_maps('fuji_fired_tile',1536,512,30,10,source=ROOT/'assets/sento_mural/ref/sento_mural__v01.png')
for img,sock in zip(maps,['Base Color','Normal','Roughness']):texture(mural,img,sock,normal=sock=='Normal')
principled(mural).inputs['Coat Weight'].default_value=.3
principled(mural).inputs['Coat Roughness'].default_value=.16
mural['surface_revision']='ceramic-refresh-v1';mural['tile_pitch_m']=.155

# Every remaining architectural material receives its own physically meaningful
# response. Shared microtextures minimize downloads and draw calls.
cloth=noise_normal('woven_fibre_normal','cloth')
stone=noise_normal('mineral_normal','stone')
plaster=noise_normal('plaster_normal','plaster')
brush=noise_normal('brushed_steel_normal','brush')
for name in ['navy_cloth','rose_cloth','straw']:
    mat=bpy.data.materials[name];texture(mat,cloth,'Normal',True,.55)
    bs=principled(mat);bs.inputs['Roughness'].default_value=.82
    bs.inputs['Sheen Weight'].default_value=.12
for name in ['warm_plaster','garden_stone','sage_foliage']:
    mat=bpy.data.materials[name];texture(mat,stone if name=='garden_stone' else plaster,'Normal',True,.65 if name=='garden_stone' else .28)
    principled(mat).inputs['Roughness'].default_value=.79 if name=='garden_stone' else .86
# Match dark timber to the existing photographed hinoki grain, retaining CC0 provenance.
cedar=bpy.data.materials['cedar'];dark=bpy.data.materials['dark_cedar']
for node in cedar.node_tree.nodes:
    if node.type!='TEX_IMAGE':continue
    if 'nor' in node.image.name:texture(dark,node.image,'Normal',True,.45)
    elif 'diff' in node.image.name:
        pixels=np.array(node.image.pixels[:],dtype=np.float32).reshape(node.image.size[1],node.image.size[0],4)[:,:,:3]
        stained=image('stained_hinoki_color',pixels*np.array([.42,.33,.25]),True)
        texture(dark,stained,'Base Color')
principled(dark).inputs['Roughness'].default_value=.5
principled(cedar).inputs['Roughness'].default_value=.58
metal=bpy.data.materials['brushed_metal'];texture(metal,brush,'Normal',True,.3)
principled(metal).inputs['Metallic'].default_value=.92
principled(metal).inputs['Roughness'].default_value=.24
principled(metal).inputs['Base Color'].default_value=(.63,.68,.67,1)
mirror=principled(bpy.data.materials['mirror_glass'])
mirror.inputs['Metallic'].default_value=1;mirror.inputs['Roughness'].default_value=.075
mirror.inputs['Base Color'].default_value=(.82,.86,.86,1)

# Rebuild robust surface normals and eliminate zero-area legacy architecture
# triangles. Keep topology envelopes and every named visibility/socket contract.
import bmesh
removed=0
for obj in bpy.data.objects:
    if obj.type!='MESH' or obj.name.startswith('npc_'):continue
    bm=bmesh.new();bm.from_mesh(obj.data)
    bad=[f for f in bm.faces if f.calc_area()<1e-12]
    removed+=len(bad);bmesh.ops.delete(bm,geom=bad,context='FACES_ONLY')
    bm.to_mesh(obj.data);bm.free();obj.data.update()

# Use the independently rebuilt NPCs when supplied, keeping all slot transforms.
# A node's world-space mesh is converted into the existing high node's local frame.
visitor_material_bank = {}
for slot in [o for o in bpy.data.objects if o.name.startswith('npc_slot_')]:
    role=slot.get('npc_role'); path=ROOT/'public/models'/f'{role}.glb'
    marker=ROOT/'assets/ceramic-refresh/characters'/'complete.json'
    if not marker.exists():continue
    high=next((o for o in slot.children if o.name.startswith('npc_high_')),None)
    if high is None:continue
    old_children=list(high.children_recursive)
    before=set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    imported=set(bpy.data.objects)-before
    meshes=[o for o in imported if o.type=='MESH']
    # The authored visitor frame is carried by the previous descendant root.
    old_root=next((o for o in high.children),None)
    for obj in meshes:
        for index, material in enumerate(obj.data.materials):
            key=(role,index)
            if key not in visitor_material_bank:visitor_material_bank[key]=material
            else:obj.data.materials[index]=visitor_material_bank[key]
        obj.matrix_world=high.matrix_world @ obj.matrix_world
        matrix=obj.matrix_world.copy();obj.parent=high;obj.matrix_world=matrix
        obj['source_sha256']=SHA(path);obj['source_author']='Quaternius'
    for obj in old_children:bpy.data.objects.remove(obj,do_unlink=True)
    for obj in imported:
        if obj not in meshes:bpy.data.objects.remove(obj,do_unlink=True)
    slot['source_sha256']=SHA(path);slot['source_glb']=f'public/models/{role}.glb'
    high['source_sha256']=SHA(path)

# Pack, scrub operator paths, save native editable source, then publish only GLB.
for img in bpy.data.images:
    if img.size[0] and img.type=='IMAGE':
        if not img.packed_file:img.pack()
        img.filepath='//textures/'+img.name.split('.')[0]+'.png'
        for packed in img.packed_files:packed.filepath=img.filepath
for screen in bpy.data.screens:
    for area in screen.areas:
        for sp in area.spaces:
            if sp.type=='FILE_BROWSER' and sp.params:sp.params.directory=b'//'
bpy.context.scene.render.filepath='//'
bpy.context.preferences.filepaths.save_version=0
blend=OUT/'sento_environment__ceramic.blend'
bpy.ops.wm.save_as_mainfile(filepath=str(blend),compress=True)
output=ROOT/'public/models/sento_environment.glb'
bpy.ops.export_scene.gltf(filepath=str(output),export_format='GLB',export_extras=True,
    export_cameras=False,export_lights=False,export_yup=True,export_animations=False)
report={'source':str(SOURCE.relative_to(ROOT)),'source_sha256':SHA(SOURCE),
    'output':str(output.relative_to(ROOT)),'sha256':SHA(output),'bytes':output.stat().st_size,
    'blend':str(blend.relative_to(ROOT)),'blend_sha256':SHA(blend),'removed_degenerate_triangles':removed,
    'method':'Blender re-authored PBR ceramic/mural, wood, mineral, metal and woven material library; preserved architecture placement frames',
    'tile_mural':{'columns':30,'rows':10,'pitch_m':.155,'map_size':[1536,512]},
    'original_objects':original_objects,'textures':{p.name:SHA(p) for p in TEX.glob('*.png')}}
(OUT/'production.json').write_text(json.dumps(report,indent=2)+'\n')
print('SURFACE_REBUILD',output.stat().st_size,SHA(output),flush=True)
