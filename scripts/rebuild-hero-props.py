"""Re-author the prop material/shape masters and all matching distance variants.

Run from repository root:
  Blender --background --python-exit-code 1 --python scripts/rebuild-hero-props.py
The fixed source revision is read from git, never from a previously overwritten
runtime file. Source-derived geometry retains its attribution. --render writes
identically lit before/after studio views of the actual GLB exports.
"""
import argparse, hashlib, json, math, struct, subprocess, sys
from pathlib import Path
import bpy, bmesh, numpy as np
from mathutils import Vector

ROOT=Path.cwd(); OUT=ROOT/'assets/ceramic-refresh/props'; BASE=ROOT/'.local/ceramic-props-base'
OUT.mkdir(parents=True,exist_ok=True); BASE.mkdir(parents=True,exist_ok=True)
IDS='duck hat_sauna_duck bath_stool bath_stool_lod_medium bath_stool_lod_far wash_basin wash_basin_lod_medium wash_basin_lod_far soap towel milk_bottle coin_500 sauna_key'.split()
p=argparse.ArgumentParser();p.add_argument('--render',action='store_true');p.add_argument('--render-only',action='store_true');p.add_argument('--only',default='');args=p.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def strip_png(path):
 # Preserve pixel data and chunk CRCs; remove metadata from reproducible previews.
 raw=path.read_bytes();assert raw[:8]==b'\x89PNG\r\n\x1a\n'
 clean=bytearray(raw[:8]);offset=8
 while offset<len(raw):
  count=struct.unpack_from('>I',raw,offset)[0];end=offset+count+12
  assert end<=len(raw)
  if raw[offset+4:offset+8] not in (b'tEXt',b'zTXt',b'iTXt',b'eXIf'):
   clean.extend(raw[offset:end])
  offset=end
 path.write_bytes(clean)
def active(o):
 bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o

def load(id,after=False):
 bpy.ops.wm.read_factory_settings(use_empty=True)
 bpy.ops.import_scene.gltf(filepath=str(ROOT/'public/models'/f'{id}.glb' if after else BASE/f'{id}.glb'))
 return [o for o in bpy.data.objects if o.type=='MESH']

def box(o):
 pts=[o.matrix_world @ v.co for v in o.data.vertices]
 return np.array([min(v[i] for v in pts) for i in range(3)]),np.array([max(v[i] for v in pts) for i in range(3)])

def exact_frame(o,lo,hi):
 nlo,nhi=box(o)
 for v in o.data.vertices:v.co=Vector((np.array(v.co)-nlo)/(nhi-nlo)*(hi-lo)+lo)
 o.data.update()

def bsdf(m):return next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
def polish(m,rough,coat=0):
 n=bsdf(m);n.inputs['Roughness'].default_value=rough;n.inputs['Coat Weight'].default_value=coat;n.inputs['Coat Roughness'].default_value=.18
 return n

def palette(o,fn):
 for a in list(o.data.color_attributes):o.data.color_attributes.remove(a)
 col=o.data.color_attributes.new(name='Crafted finish',type='FLOAT_COLOR',domain='POINT')
 for v in o.data.vertices:col.data[v.index].color=(*fn(v.co),1)
 for mat in o.data.materials:
  n=mat.node_tree.nodes.new('ShaderNodeVertexColor');n.layer_name=col.name
  mat.node_tree.links.new(n.outputs['Color'],bsdf(mat).inputs['Base Color'])

def smooth_shape(o,weight,iterations,factor):
 # Laplacian fairing removes reconstruction dents while locking contact,
 # openings and accessory locations. Store the exact external placement frame.
 lo,hi=box(o);active(o)
 # glTF duplicates UV/normal seams. Weld positions before sculpt fairing so
 # each side of a seam moves together and cannot split into visible cracks.
 bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=1e-6);bm.to_mesh(o.data);bm.free()
 if o.data.has_custom_normals:
  bpy.ops.mesh.customdata_custom_splitnormals_clear()
 g=o.vertex_groups.new(name='Surface fairing with feature anchors')
 for v in o.data.vertices:
  w=weight(v.co)
  if w>0:g.add([v.index],w,'REPLACE')
 mod=o.modifiers.new('Fair manufactured surface','SMOOTH');mod.vertex_group=g.name;mod.factor=factor;mod.iterations=iterations
 bpy.ops.object.modifier_apply(modifier=mod.name);exact_frame(o,lo,hi)


def woven_normal(m,name,repeat):
 size=256;y,x=np.mgrid[0:size,0:size].astype(float);u=x/size;v=y/size
 # Raised interlaced yarns, not a photographic shadow baked into colour.
 warp=np.cos(u*math.tau*16);weft=np.cos(v*math.tau*16)
 check=np.sin(u*math.tau*8)*np.sin(v*math.tau*8)
 h=.45*(warp*(.5+.5*check)+weft*(.5-.5*check))+.03*np.sin((u+v)*math.tau*47)
 dx=(np.roll(h,-1,axis=1)-np.roll(h,1,axis=1))*.85;dy=(np.roll(h,-1,axis=0)-np.roll(h,1,axis=0))*.85
 data=np.stack([-dx,-dy,np.ones_like(dx)],axis=2);data/=np.linalg.norm(data,axis=2)[:,:,None]
 rgba=np.concatenate([data*.5+.5,np.ones((size,size,1))],axis=2).astype(np.float32)
 im=bpy.data.images.new(name,width=size,height=size,alpha=False);im.colorspace_settings.name='Non-Color';im.pixels.foreach_set(rgba.ravel());im.filepath_raw=str(OUT/f'{name}.png');im.file_format='PNG';im.save();strip_png(Path(im.filepath_raw));im.pack();im.filepath='//'+name+'.png'
 nodes=m.node_tree.nodes;links=m.node_tree.links
 uv=nodes.new('ShaderNodeTexCoord');mapping=nodes.new('ShaderNodeMapping');mapping.inputs['Scale'].default_value=(repeat,repeat,repeat)
 tex=nodes.new('ShaderNodeTexImage');tex.image=im;normal=nodes.new('ShaderNodeNormalMap');normal.inputs['Strength'].default_value=.38
 links.new(uv.outputs['UV'],mapping.inputs['Vector']);links.new(mapping.outputs['Vector'],tex.inputs['Vector']);links.new(tex.outputs['Color'],normal.inputs['Color']);links.new(normal.outputs['Normal'],bsdf(m).inputs['Normal'])
 bsdf(m).inputs['Sheen Weight'].default_value=.28;bsdf(m).inputs['Sheen Roughness'].default_value=.65


def mesh(name,verts,faces,mat):
 d=bpy.data.meshes.new(name+' authored topology');d.from_pydata(verts,[],faces);d.update()
 o=bpy.data.objects.new(name,d);bpy.context.scene.collection.objects.link(o);d.materials.append(mat)
 bm=bmesh.new();bm.from_mesh(d);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(d);bm.free()
 for f in d.polygons:f.use_smooth=True
 return o


def lathe(name,profile,n,mat):
 # Closed underside -> rounded heel -> rolled rim -> inner wall -> bowl floor.
 verts=[(0,0,profile[0][1])]
 for r,z in profile[1:-1]:
  verts.extend((r*math.cos(i*math.tau/n),r*math.sin(i*math.tau/n),z) for i in range(n))
 end=len(verts);verts.append((0,0,profile[-1][1]));faces=[];rows=len(profile)-2
 for i in range(n):
  j=(i+1)%n;faces.append((0,1+j,1+i))
  for row in range(rows-1):
   a=1+row*n;b=a+n;faces.append((a+i,a+j,b+j,b+i))
  a=1+(rows-1)*n;faces.append((a+i,a+j,end))
 o=mesh(name,verts,faces,mat)
 normals=[(0,0,-1)]
 for row,(r,z) in enumerate(profile[1:-1],1):
  dr=profile[row+1][0]-profile[row-1][0];dz=profile[row+1][1]-profile[row-1][1]
  normals.extend(tuple(Vector((dz*math.cos(i*math.tau/n),dz*math.sin(i*math.tau/n),-dr)).normalized()) for i in range(n))
 normals.append((0,0,1));o.data.normals_split_custom_set_from_vertices(normals)
 return o


def basin(id):
 old=load('wash_basin')[0];mat=old.data.materials[0];bpy.data.objects.remove(old,do_unlink=True)
 # Deliberately supported sections replace angular reconstructed plastic with a
 # continuous manufactured profile. Both rolled lip and inner floor are real.
 profile=[(0,0),(.056,0),(.065,.001),(.068,.003),(.069,.007),(.073,.025),(.082,.060),(.089,.079),(.093,.083),(.098,.084),(.100,.086),(.100,.088),(.098,.090),(.094,.090),(.091,.088),(.090,.085),(.086,.078),(.080,.060),(.070,.025),(.066,.015),(.060,.012),(.050,.011),(0,.011)]
 if id.endswith('medium'):
  profile=[profile[i] for i in [0,1,3,5,7,9,10,11,12,14,15,17,19,21,22]];n=32
 elif id.endswith('far'):
  profile=[profile[i] for i in [0,1,3,5,7,10,12,14,17,19,21,22]];n=16
 else:
  profile=[profile[i] for i in [0,1,3,5,7,9,10,11,12,13,14,15,17,19,21,22]];n=96
 o=lathe(id,profile,n,mat);mat.name='Honey yellow polished moulded basin';polish(mat,.24,.28)
 palette(o,lambda v:(.78,.46,.055) if .075<v.z<.083 and math.hypot(v.x,v.y)>.086 else (.97,.66,.14))
 return [o],'Original revolved manufactured profile with thick rolled rim, continuous concave interior, supported heel and warm two-tone mould line; three authored LOD profiles.'


def stool(id):
 objects=load(id);o=objects[0]
 smooth_shape(o,lambda v:0 if v.z<.008 or (abs(v.x)<.052 and abs(v.y)<.026 and v.z>.276) else .6,3,.22)
 m=o.data.materials[0];m.name='Ivory polished moulded stool';polish(m,.23,.24)
 bsdf(m).inputs['Base Color'].default_value=(.88,.85,.75,1)
 return objects,'Feature-constrained sculpt fairing of all distance variants, locked drain and contact bands; warm ivory polished plastic with softened reflection.'


def project_uv(o):
 uv=o.data.uv_layers.active or o.data.uv_layers.new(name='Weave UV')
 for poly in o.data.polygons:
  axes=sorted(range(3),key=lambda i:abs(poly.normal[i]))[:2]
  for li in poly.loop_indices:
   v=o.data.vertices[o.data.loops[li].vertex_index].co
   uv.data[li].uv=(v[axes[0]]/.26+.5,v[axes[1]]/.26+.5)


def generic(id):
 objects=load(id)
 if id=='duck':
  o=next(o for o in objects if 'body' in o.name)
  smooth_shape(o,lambda v:0 if v.z<.008 or v.z>.185 else .55,4,.3)
  for m in o.data.materials:m.name='Warm rubber duck with soft gloss';polish(m,.26,.22)
  for eye in (o for o in objects if 'eyes' in o.name):
   for m in eye.data.materials:polish(m,.115,.36)
  note='Source-derived rubber-body sculpt fairing removes torso reconstruction ripples while preserving face, footless underside and exact attachment sockets; separate glossy eyes and rubber clearcoat.'
 elif id=='hat_sauna_duck':
  o=objects[0];smooth_shape(o,lambda v:0 if v.z<.008 or v.z>.13 else .4,2,.15)
  m=o.data.materials[0];m.name='Pale sage interlaced sauna felt';polish(m,.88);woven_normal(m,'sauna_felt_normal',5)
  note='Retained hollow fitted profile, smoothed crown transitions and packed tangent-space fibre normal with cloth sheen.'
 elif id=='towel':
  o=objects[0];lo,hi=box(o)
  for v in o.data.vertices:
   if v.co.z>.008:
    t=(v.co.z-.008)/.032
    v.co.z+=.0025*t*math.sin(v.co.x*44)*math.cos(v.co.y*26)
  exact_frame(o,lo,hi);project_uv(o)
  for m in o.data.materials:polish(m,.93);woven_normal(m,'cotton_weave_normal',7)
  note='Re-sculpted folded cloth crown and hems; physically scaled UVs, packed interlaced cotton normal and cloth sheen.'
 elif id=='soap':
  o=objects[0];lo,hi=box(o)
  for v in o.data.vertices:
   if .01<v.co.z<.07:v.co.x*=1-.008*math.sin(v.co.z/.08*math.pi)
  exact_frame(o,lo,hi)
  for i,m in enumerate(o.data.materials):polish(m,.24 if i==0 else .48,.22 if i==0 else 0)
  note='Slightly concave manufactured shoulder and polished damp soap finish; original pressed top mark and exact slip-hazard visual frame preserved.'
 elif id=='milk_bottle':
  o=objects[0]
  for i,m in enumerate(o.data.materials):polish(m,.145 if i==0 else .76,.65 if i==0 else 0)
  # Improve shoulder curvature without changing cap thumb-edge or contact.
  smooth_shape(o,lambda v:.2 if .125<v.z<.17 else 0,2,.15)
  note='Fairer bottle shoulder and glass-coated milk body with separate matte paper seal; original continuous lathed shell and thumb edge preserved.'
 elif id in ('coin_500','sauna_key'):
  o=objects[0];active(o)
  for m in o.data.materials:
   n=polish(m,.22 if id=='coin_500' else .29,.08);n.inputs['Metallic'].default_value=.92
  # Correct face-weighted normals on chamfers rather than changing gameplay scale.
  for f in o.data.polygons:f.use_smooth=True
  mod=o.modifiers.new('Weighted manufactured bevel normals','WEIGHTED_NORMAL');mod.keep_sharp=True;mod.weight=40
  try:bpy.ops.object.modifier_apply(modifier=mod.name)
  except RuntimeError:o.modifiers.remove(mod)
  note='Rebuilt weighted bevel normals and high-metal reflectance for the retained licensed metal geometry. Retired collectible, not reactivated in gameplay.'
 return objects,note


def inspect(path):
 b=path.read_bytes();length=struct.unpack_from('<I',b,12)[0];j=json.loads(b[20:20+length]);meshes=load(path.stem,True)
 pts=[o.matrix_world @ v.co for o in meshes for v in o.data.vertices]
 lo=[min(v[i] for v in pts) for i in range(3)];hi=[max(v[i] for v in pts) for i in range(3)]
 l=[lo[0],lo[2],-hi[1]];h=[hi[0],hi[2],-lo[1]];dims=[h[i]-l[i] for i in range(3)]
 tri=sum((j['accessors'][p['indices']]['count']//3 if 'indices'in p else j['accessors'][p['attributes']['POSITION']]['count']//3) for m in j['meshes'] for p in m['primitives'])
 return {'sha256':sha(path),'glb_bytes':len(b),'glb_mb':len(b)/1e6,'triangles':tri,'vertices':sum(len(o.data.vertices) for o in meshes),'materials':len(j.get('materials',[])),'textures':len(j.get('textures',[])),'images':len(j.get('images',[])),'texture_px':max([max(im.size) for im in bpy.data.images if im.size[0]] or [0]),'bounds':{'min':l,'max':h},'width':dims[0],'height':dims[1],'depth':dims[2],'max_width':max(dims[0],dims[2]),'finite_vertices':all(math.isfinite(c) for v in pts for c in v),'measured_date':'2026-12-01','tool':'Blender 5.2.4 actual exported GLB reimport'}


def render(id,after):
 objects=load(id,after);pts=[o.matrix_world @ v.co for o in objects for v in o.data.vertices];lo=Vector([min(v[i] for v in pts) for i in range(3)]);hi=Vector([max(v[i] for v in pts) for i in range(3)]);center=(lo+hi)/2;span=max(hi-lo)
 sc=bpy.context.scene;sc.render.engine='CYCLES';sc.cycles.samples=24;sc.cycles.use_denoising=True;sc.render.resolution_x=512;sc.render.resolution_y=512;sc.render.resolution_percentage=100;sc.render.image_settings.file_format='PNG';sc.view_settings.view_transform='AgX'
 sc.world=bpy.data.worlds.new('Studio ambient');sc.world.use_nodes=True;sc.world.node_tree.nodes['Background'].inputs[0].default_value=(.22,.28,.32,1);sc.world.node_tree.nodes['Background'].inputs[1].default_value=.45
 for name,off,power,size in [('Large softbox',(-1.8,-2.3,2.9),75,2.2),('Window strip',(2.4,.2,2.1),50,1.3),('Soft fill',(-1,2,1),40,1.8)]:
  d=bpy.data.lights.new(name,'AREA');d.energy=power*span*span*6;d.shape='RECTANGLE';d.size=span*size;d.size_y=span*size*.65;o=bpy.data.objects.new(name,d);sc.collection.objects.link(o);o.location=center+Vector(off)*span;o.rotation_euler=(center-o.location).to_track_quat('-Z','Y').to_euler()
 cam=bpy.data.cameras.new('Studio camera');o=bpy.data.objects.new('Studio camera',cam);sc.collection.objects.link(o);o.location=center+Vector((1.55,-2.4,1.3))*span;o.rotation_euler=(center-o.location).to_track_quat('-Z','Y').to_euler();cam.type='ORTHO';cam.ortho_scale=span*1.5;sc.camera=o
 sc.render.filepath=str(OUT/f'{id}__{"after" if after else "before"}.png');bpy.ops.render.render(write_still=True);strip_png(Path(sc.render.filepath))


def run(id):
 objects,note=basin(id) if id.startswith('wash_basin') else stool(id) if id.startswith('bath_stool') else generic(id)
 for o in bpy.data.objects:
  if o.type in ('MESH','EMPTY'):o.select_set(True)
  o['craft_revision']='ceramic-refresh-2026-12-01'
 # Portable packed source files: no private absolute paths inside the master.
 for im in bpy.data.images:
  if im.has_data and not im.packed_file:im.pack()
  rel='//'+Path(im.name).name
  im.filepath='//'+'x'*1000;im.filepath=rel
  for f in im.packed_files:
   f.filepath='//'+'x'*1000;f.filepath=rel
 sc=bpy.context.scene;sc.render.filepath='//'
 for screen in bpy.data.screens:
  for area in screen.areas:
   for space in area.spaces:
    if space.type=='FILE_BROWSER' and space.params is not None:
     space.params.directory=b'/'*1023;space.params.directory=b'//'
 bpy.context.preferences.filepaths.save_version=0
 master=OUT/f'{id}.blend';bpy.ops.wm.save_as_mainfile(filepath=str(master),compress=True)
 path=ROOT/'public/models'/f'{id}.glb'
 bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,export_yup=True,export_extras=False,export_cameras=False,export_lights=False,export_animations=False,export_image_format='AUTO',export_copyright='Sento Duck Explorer; inherited sources retain the accompanying asset license')
 result=inspect(path);result['blend_sha256']=sha(master);result['replaced_asset_sha256']=sha(BASE/f'{id}.glb');construction_id='wash_basin' if id.startswith('wash_basin') else id;result['construction_input']={'asset_id':construction_id,'revision':'c132d40','sha256':sha(BASE/f'{construction_id}.glb')};result['source_sha256']=result['construction_input']['sha256'];result['method']=note;result['blend_file']=str(master.relative_to(ROOT));result['revision']='ceramic-refresh'
 (OUT/f'{id}.json').write_text(json.dumps(result,indent=2)+'\n');print('PROP_DONE',id,json.dumps(result),flush=True)
 if args.render:
  render(id,False);render(id,True)

# Prepare every fixed input before a partial rebuild (LOD requests need masters).
for source_id in IDS:
 fixed_source=subprocess.check_output(['git','show',f'c132d40:public/models/{source_id}.glb'])
 cached=BASE/f'{source_id}.glb'
 # Always verify even a pre-existing private cache; never accept a stale input.
 if not cached.exists() or cached.read_bytes()!=fixed_source:cached.write_bytes(fixed_source)
 assert cached.read_bytes()==fixed_source

for id in (args.only.split(',') if args.only else IDS):
 if args.render_only:render(id,False);render(id,True)
 else:run(id)
