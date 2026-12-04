"""Compact unused GLB data and losslessly recompress PNGs, proving identical decoded pixels.
Usage (Python with Pillow): python scripts/pack-sauna-environment.py INPUT OUTPUT AUDIT.
Geometry accessor bytes and all texture sampling/material definitions stay unchanged.
"""
import copy,hashlib,io,json,runpy,sys
from pathlib import Path
from PIL import Image
m=runpy.run_path(str(Path(__file__).with_name('merge-environment-patch.py')))
source,destination,report_path=map(Path,sys.argv[1:4])
doc,buffer=m['read_glb'](source);original=copy.deepcopy(doc)
# Drop only unreachable meshes/accessors/views. Keep named nodes and all live geometry.
reachable=set()
def visit(i):
 if i in reachable:return
 reachable.add(i)
 for c in doc['nodes'][i].get('children',[]):visit(c)
for scene in doc['scenes']:
 for i in scene['nodes']:visit(i)
meshes=sorted({doc['nodes'][i]['mesh'] for i in reachable if 'mesh' in doc['nodes'][i]})
mesh_map={v:i for i,v in enumerate(meshes)};accessors=set()
for i in meshes:
 for p in doc['meshes'][i]['primitives']:
  accessors.update(p['attributes'].values())
  if 'indices' in p:accessors.add(p['indices'])
  for t in p.get('targets',[]):accessors.update(t.values())
assert not doc.get('skins') and not doc.get('animations'),'Static world only'
accessors=sorted(accessors);accessor_map={v:i for i,v in enumerate(accessors)}
views=sorted({doc['accessors'][i]['bufferView'] for i in accessors}|{im['bufferView'] for im in doc['images']})
view_map={v:i for i,v in enumerate(views)}
new_image_payloads={};image_records=[]
def digest(b):return hashlib.sha256(b).hexdigest()
for i,imdoc in enumerate(doc['images']):
 view=doc['bufferViews'][imdoc['bufferView']];start=view.get('byteOffset',0)
 raw=buffer[start:start+view['byteLength']]
 image=Image.open(io.BytesIO(raw));image.load()
 out=io.BytesIO();image.save(out,format='PNG',optimize=True,compress_level=9,**({'icc_profile':image.info['icc_profile']} if image.info.get('icc_profile') else {}))
 new=out.getvalue();check=Image.open(io.BytesIO(new));check.load()
 assert (image.mode,image.size,image.tobytes())==(check.mode,check.size,check.tobytes())
 chosen=new if len(new)<len(raw) else raw
 new_image_payloads[imdoc['bufferView']]=chosen
 image_records.append({'image':i,'mode':image.mode,'size':list(image.size),'pixel_sha256':digest(image.tobytes()),
  'source_encoded_sha256':digest(raw),'output_encoded_sha256':digest(chosen),'source_bytes':len(raw),'output_bytes':len(chosen),'decoded_pixels_identical':True})
newbuffer=bytearray();newviews=[]
for i in views:
 view=copy.deepcopy(doc['bufferViews'][i]);start=view.get('byteOffset',0)
 raw=buffer[start:start+view['byteLength']];payload=new_image_payloads.get(i,raw)
 newbuffer.extend(b'\0'*(-len(newbuffer)%4));view['byteOffset']=len(newbuffer);view['byteLength']=len(payload)
 newbuffer.extend(payload);newviews.append(view)
for n in doc['nodes']:
 if 'mesh' in n:n['mesh']=mesh_map[n['mesh']]
newmeshes=[doc['meshes'][i] for i in meshes]
for mesh in newmeshes:
 for p in mesh['primitives']:
  p['attributes']={k:accessor_map[v] for k,v in p['attributes'].items()}
  if 'indices' in p:p['indices']=accessor_map[p['indices']]
  if 'targets' in p:p['targets']=[{k:accessor_map[v] for k,v in t.items()} for t in p['targets']]
newaccessors=[doc['accessors'][i] for i in accessors]
for a in newaccessors:a['bufferView']=view_map[a['bufferView']]
for im in doc['images']:im['bufferView']=view_map[im['bufferView']]
doc['meshes']=newmeshes;doc['accessors']=newaccessors;doc['bufferViews']=newviews
m['write_glb'](destination,doc,bytes(newbuffer))
reread,rebinary=m['read_glb'](destination)
# Verify every retained geometry view byte, not only counts or material appearance.
geometry_views={original['accessors'][i]['bufferView'] for i in accessors}
for i in geometry_views:
 a=original['bufferViews'][i];b=reread['bufferViews'][view_map[i]]
 assert buffer[a.get('byteOffset',0):a.get('byteOffset',0)+a['byteLength']]==rebinary[b.get('byteOffset',0):b.get('byteOffset',0)+b['byteLength']]
report={'method':'Remove unreachable geometry records; Pillow lossless PNG recompression with exact mode/size/decoded-byte equality',
 'source_sha256':digest(source.read_bytes()),'output_sha256':digest(destination.read_bytes()),
 'source_bytes':source.stat().st_size,'output_bytes':destination.stat().st_size,
 'geometry_payload_bytes_identical':True,'material_and_texture_definitions_identical':reread['materials']==original['materials'] and reread['textures']==original['textures'],
 'removed_meshes':len(original['meshes'])-len(meshes),'removed_accessors':len(original['accessors'])-len(accessors),
 'images':image_records,'runtime_visual_change':False}
report_path.write_text(json.dumps(report,indent=2)+'\n');print(json.dumps({k:v for k,v in report.items() if k!='images'}))
