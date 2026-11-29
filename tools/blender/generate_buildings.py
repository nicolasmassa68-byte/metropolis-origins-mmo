#!/usr/bin/env python3
"""Metropolis Origins MMO - architecture collection v1.
Run: blender -b --python tools/blender/generate_buildings.py -- --output ./generated/buildings
Outputs 90 GLB files with mesh geometry and PBR colors, plus an index JSON.
Blender 4.x, no external add-ons. Does not alter game state or saves.
"""
import bpy, math, sys, json, random
from pathlib import Path
from mathutils import Vector

RACES = ('human','dwarf','elf','dragon','orc','fairy')
KINDS = ('chief','hut','store','work','guard','pen','fire','port','palisade','farm','gather',
         'sawmill','rabbit_trap','reservoir','quarry')
PALETTES = {
 'human': {'wall': '#CAB38D','roof':'#8F4B37','wood':'#59402E','stone':'#88847C','accent':'#D8AC51','leaf':'#63844A'},
 'dwarf': {'wall': '#797B79','roof':'#4C5A62','wood':'#4E3528','stone':'#62686D','accent':'#D7A74C','leaf':'#4E7257'},
 'elf': {'wall': '#D6C9A8','roof':'#507E55','wood':'#76563A','stone':'#A6AB91','accent':'#97C9A3','leaf':'#508B54'},
 'dragon': {'wall': '#68616B','roof':'#392E3C','wood':'#50404C','stone':'#363840','accent':'#E56A36','leaf':'#8E3C4B'},
 'orc': {'wall': '#967E65','roof':'#4E5544','wood':'#514132','stone':'#62655A','accent':'#C3A06B','leaf':'#66784A'},
 'fairy': {'wall': '#E3CBB5','roof':'#AF6AB2','wood':'#765D59','stone':'#B3A4B5','accent':'#8CE0CB','leaf':'#8BA95B'},
}
FOOTPRINTS = {
'human':{'chief':(2.80,2.85),'hut':(2.41,2.58),'store':(2.25,2.72),'work':(2.46,3.55),'guard':(2.24,2.26),'pen':(1.91,1.90),'fire':(1.49,1.38),'port':(2.15,2.22),'palisade':(2.36,.40),'farm':(1.83,1.76),'gather':(1.83,1.76)},
'dwarf':{'chief':(3.10,3.42),'hut':(2.54,3.14),'store':(2.39,2.22),'work':(2.39,2.19),'guard':(2.21,2.21),'pen':(2.31,2.31),'fire':(1.87,1.66),'port':(2.09,2.72),'palisade':(2.55,.63),'farm':(2.04,1.94),'gather':(2.02,1.52)},
'elf':{'chief':(4.48,4.48),'hut':(3.23,3.45),'store':(2.80,2.77),'work':(2.82,2.79),'guard':(2.52,2.41),'pen':(2.31,2.16),'fire':(2.09,1.43),'port':(2.08,2.48),'palisade':(2.99,.61),'farm':(2.05,1.55),'gather':(1.83,1.66)},
'dragon':{'chief':(3.70,3.91),'hut':(2.99,3.25),'store':(2.31,2.61),'work':(2.28,2.61),'guard':(2.21,2.21),'pen':(2.37,2.27),'fire':(1.72,1.72),'port':(2.11,2.77),'palisade':(2.61,.77),'farm':(2.20,1.94),'gather':(1.65,1.55)},
'orc':{'chief':(3.58,3.70),'hut':(2.80,3.01),'store':(2.41,2.61),'work':(2.41,2.69),'guard':(2.31,2.69),'pen':(2.27,2.25),'fire':(1.99,1.79),'port':(2.12,2.70),'palisade':(2.65,.62),'farm':(2.04,1.79),'gather':(2.09,1.51)},
'fairy':{'chief':(3.22,3.16),'hut':(3.14,3.02),'store':(2.79,2.79),'work':(2.63,2.63),'guard':(2.47,2.47),'pen':(2.20,2.26),'fire':(1.81,1.96),'port':(1.89,2.65),'palisade':(2.73,.44),'farm':(2.05,2.01),'gather':(1.83,1.77)}
}
SPECIAL_SIZES={'rabbit_trap':(0.96,.93),'reservoir':(2.05,2.05),'quarry':(2.8,2.6)}
SAWMILL={'human':(2.85,2.50),'dwarf':(2.95,2.70),'elf':(3.05,2.85),
         'dragon':(3.00,2.80),'orc':(2.95,2.70),'fairy':(2.65,2.60)}
MATS={}
def rgba(hexcode):
 h=hexcode.lstrip('#')
 c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
 return tuple(((v+.055)/1.055)**2.4 if v>.04045 else v/12.92 for v in c)+(1,)
def material(key, color, metallic=0, roughness=.8, emission=0):
 name=key+'_'+color
 if name in MATS:return MATS[name]
 m=bpy.data.materials.new(name);m.diffuse_color=rgba(color);m.use_nodes=True
 p=m.node_tree.nodes.get('Principled BSDF')
 p.inputs['Base Color'].default_value=rgba(color)
 p.inputs['Metallic'].default_value=metallic
 p.inputs['Roughness'].default_value=roughness
 if emission:
  p.inputs['Emission Color'].default_value=rgba(color)
  p.inputs['Emission Strength'].default_value=emission
 MATS[name]=m;return m
def mat(p,key,metal=0,glow=0):
 return material(key,p[key],metal,.78,glow)
def assign(obj,m):
 obj.data.materials.append(m);return obj
def box(name,loc,scale,m,bevel=.045):
 bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
 o=bpy.context.object;o.name=name
 o.dimensions=scale;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 if bevel:
  mod=o.modifiers.new('Hand-crafted edges','BEVEL');mod.width=bevel;mod.segments=2
  mod.affect='EDGES' if hasattr(mod,'affect') else None
  mod2=o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
 assign(o,m);return o
def cyl(name,loc,r,depth,m,vertices=12):
 bpy.ops.mesh.primitive_cylinder_add(vertices=vertices,radius=r,depth=depth,location=loc)
 return assign(bpy.context.object,m)
def cone(name,loc,base,top,depth,m,vertices=12):
 bpy.ops.mesh.primitive_cone_add(vertices=vertices,radius1=base,radius2=top,depth=depth,location=loc)
 return assign(bpy.context.object,m)
def beam(name,a,b,width,m):
 a,b=Vector(a),Vector(b);delta=b-a
 o=box(name,(a+b)*.5,(width,width,delta.length),m,min(.025,width*.12))
 o.rotation_euler=delta.to_track_quat('Z','Y').to_euler();return o
def roof(name,w,d,z,height,m,ridge='x'):
 # Non-flat mesh, proper triangular gable silhouette.
 if ridge=='x':
  v=[(-w/2,-d/2,z),(w/2,-d/2,z),(-w/2,d/2,z),(w/2,d/2,z),(-w/2,0,z+height),(w/2,0,z+height)]
  faces=[(0,1,5,4),(4,5,3,2),(0,4,2),(1,3,5),(0,2,3,1)]
 else:
  v=[(-w/2,-d/2,z),(-w/2,d/2,z),(w/2,-d/2,z),(w/2,d/2,z),(0,-d/2,z+height),(0,d/2,z+height)]
  faces=[(0,4,5,1),(4,2,3,5),(0,2,4),(1,5,3),(0,1,3,2)]
 mesh=bpy.data.meshes.new(name);mesh.from_pydata(v,[],faces);mesh.materials.append(m);mesh.update()
 ob=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(ob)
 bevel=ob.modifiers.new('Roof edge thickness','SOLIDIFY');bevel.thickness=.045
 return ob
def torus(name,loc,major,minor,m):
 bpy.ops.mesh.primitive_torus_add(major_radius=major,minor_radius=minor,major_segments=24,minor_segments=6,location=loc)
 return assign(bpy.context.object,m)
def fence(w,d,m,posts=5):
 for iy,z in ((-1,-d*.43),(1,d*.43)):
  for i in range(posts):
   x=(-.44+i*.88/(posts-1))*w
   cyl('Palisade timber',(x,z,.35),.055,.7,m,8)
  for height in (.25,.49):
   beam('Fence rail',(-w*.45,z,height),(w*.45,z,height),.07,m)
 for x in (-w*.44,w*.44):
  for i in range(posts):
   z=(-.43+i*.86/(posts-1))*d
   cyl('Fence stake',(x,z,.34),.052,.68,m,8)
def foundation(w,d,p,h=.11):
 box('Foundation stone',(0,0,h*.5),(w*.9,d*.9,h),mat(p,'stone'),.04)
def house(kind,race,p,w,d,level=1):
 large=kind=='chief';height=(1.03 if large else .81)
 foundation(w,d,p)
 # Structural shell and separately modelled corner posts.
 if race=='dwarf':
  height*=.86
  box('Carved granite walls',(0,0,.13+height*.48),(w*.73,d*.70,height),mat(p,'stone'),.11)
  for x in (-w*.33,w*.33):
   for y in (-d*.31,d*.31):
    box('Massive corner pier',(x,y,.13+height*.46),(.15,.16,height*.94),mat(p,'wall'),.035)
  roof('Angled slate roof',w*.83,d*.83,.13+height,.33,mat(p,'roof'))
  for x in (-w*.27,w*.27):
   cone('Bronze finial',(x,0,.13+height+.40),.09,0,.22,mat(p,'accent',metal=.6),8)
 elif race=='elf':
  box('Timber heartwood hall',(0,0,.15+height*.45),(w*.56,d*.58,height*.90),mat(p,'wall'),.12)
  roof('Sweeping leaf roof',w*.88,d*.87,.15+height*.88,.51,mat(p,'roof'))
  for x in (-w*.35,w*.35):
   for y in (-d*.32,d*.32):
    beam('Living vine pillar',(x,y,.10),(x*.95,y*.95,1.20),.075,mat(p,'wood'))
  for x in (-w*.32,0,w*.32):
   cone('Leaf canopy flourish',(x,0,1.50),.15,0,.36,mat(p,'leaf'),7)
 elif race=='fairy':
  cyl('Mushroom stem',(0,0,.65),min(w,d)*.23,1.30,mat(p,'wall'),16)
  cone('Wide curved mushroom cap',(0,0,1.48),min(w,d)*.47,.07,.63,mat(p,'roof'),24)
  torus('Cap lip',(0,0,1.22),min(w,d)*.43,.035,mat(p,'accent'))
  for i in range(9):
   t=i*math.tau/9
   cyl('Cap spots',(math.cos(t)*w*.26,math.sin(t)*d*.26,1.51),.052,.013,mat(p,'accent'),10)
 elif race=='dragon':
  box('Dark basalt chamber',(0,0,.13+height*.5),(w*.71,d*.72,height),mat(p,'stone'),.055)
  roof('Obsidian roof',w*.78,d*.80,.13+height,.43,mat(p,'roof'))
  for x in (-w*.30,w*.30):
   for y in (-d*.31,d*.31):
    cone('Obsidian spire',(x,y,1.16),.14,0,.80,mat(p,'stone'),6)
  cone('Ember crystal',(0,0,1.6),.15,0,.48,mat(p,'accent',glow=.35),6)
 elif race=='orc':
  box('Rough mud and timber',(0,0,.12+height*.5),(w*.75,d*.72,height),mat(p,'wall'),.09)
  roof('Woven hide roof',w*.83,d*.82,.12+height,.35,mat(p,'roof'))
  for x in (-w*.37,w*.37):
   beam('Rough support',(x,-d*.32,.10),(x*.93,-d*.32,1.3),.11,mat(p,'wood'))
  for x in (-w*.4,w*.4):
   cone('Tusks',(x,-d*.30,1.28),.09,0,.42,mat(p,'accent'),8)
 else:
  box('Plastered timber walls',(0,0,.13+height*.5),(w*.74,d*.73,height),mat(p,'wall'),.045)
  roof('Hand fitted tiles',w*.84,d*.84,.13+height,.36,mat(p,'roof'))
  for x in (-w*.33,w*.33):
   for y in (-d*.32,d*.32):
    beam('Exposed timber frame',(x,y,.14),(x,y,.13+height),.07,mat(p,'wood'))
  for h in (.35,.75):
   beam('Half-timber beam',(-w*.35,-d*.374,h),(w*.35,-d*.374,h),.045,mat(p,'wood'))
 # Visible front door and contrasting threshold; independent of race.
 box('Recessed doorway',(0,-d*.365,.37),(w*.21,.045,.58),mat(p,'wood'),.028)
 cyl('Door handle',(w*.064,-d*.405,.35),.027,.023,mat(p,'accent',metal=.5),10).rotation_euler[0]=math.pi/2
 for x in (-w*.24,w*.24):
  box('Window trim',(x,-d*.367,.69),(.19,.035,.25),mat(p,'wood'),.014)
  box('Glazed pane',(x,-d*.388,.69),(.125,.013,.17),mat(p,'accent'),.009)
 if kind=='store':
  for x in (-w*.27,w*.27):
   cyl('Storage barrel',(x,-d*.48,.18),.13,.32,mat(p,'wood'),12)
 if kind=='work':
  box('Work table',(w*.33,-d*.25,.34),(.40,.27,.11),mat(p,'wood'),.012)
  for x in (w*.20,w*.46):
   box('Table leg',(x,-d*.25,.18),(.05,.05,.29),mat(p,'wood'),0)
 if kind=='guard':
  cone('Lookout tower pinnacle',(0,0,1.75),.19,.01,.58,mat(p,'accent'),8)
 if kind=='chief':
  beam('Chief banner pole',(w*.33,-d*.27,.17),(w*.33,-d*.27,1.96),.06,mat(p,'wood'))
  box('Chief pennant',(w*.38,-d*.27,1.72),(.22,.024,.20),mat(p,'accent'),.007)
def utility(kind,race,p,w,d,rng):
 foundation(w,d,p,.08)
 wood,stone,accent,leaf=(mat(p,k) for k in ('wood','stone','accent','leaf'))
 if kind=='fire':
  for i in range(10):
   t=i*math.tau/10
   cyl('Fire ring stone',(math.cos(t)*w*.29,math.sin(t)*d*.29,.12),.10,.17,stone,8)
  for k in range(3):
   a=k*math.pi/3
   beam('Firewood',(-.32*math.cos(a),-.32*math.sin(a),.18),(.32*math.cos(a),.32*math.sin(a),.22),.09,wood)
  for i in range(3):
   cone('Fire flame',(rng.uniform(-.10,.10),rng.uniform(-.1,.1),.43),.16,0,.65-i*.10,accent,7)
 elif kind in ('pen','palisade'):
  if kind=='pen':fence(w,d,wood,5)
  else:
   n=9
   for i in range(n):
    x=w*(-.45+.90*i/(n-1))
    cyl('Vertical defensive log',(x,0,.42),.065,.84,wood,8)
    cone('Sharpened log tip',(x,0,.91),.072,0,.20,wood,8)
   for h in (.28,.55):
    beam('Cross braces',(-w*.47,0,h),(w*.47,0,h),.08,wood)
 elif kind=='farm':
  for row in range(5):
   y=(-.34+row*.17)*d
   box('Cultivated earth bed',(0,y,.10),(w*.83,d*.12,.10),mat(p,'wall'),.018)
   for i in range(8):
    x=(-.37+i*.105)*w
    beam('Crop stem',(x,y,.16),(x,y,.33+rng.random()*.10),.018,leaf)
    cone('Crop leaf',(x,y,.37),.055,0,.13,accent if race=='dragon' else leaf,6)
 elif kind=='port':
  for i in range(6):
   y=(-.37+i*.14)*d
   box('Pier plank',(0,y,.18),(w*.73,d*.12,.10),wood,.015)
  for x in (-w*.31,w*.31):
   for y in (-d*.31,d*.31):
    cyl('Pier timber support',(x,y,.14),.075,.28,wood,9)
  beam('Mooring post',(w*.37,d*.21,.15),(w*.37,d*.21,.80),.11,wood)
 elif kind=='reservoir':
  cyl('Water tank',(0,0,.47),min(w,d)*.34,.83,wood,20)
  torus('Tank metal ring',(0,0,.28),min(w,d)*.34,.037,accent)
  torus('Tank upper rim',(0,0,.87),min(w,d)*.34,.04,accent)
  cyl('Visible water surface',(0,0,.895),min(w,d)*.31,.016,material('water','#49A9C3',0,.17),24)
  beam('Filling spout',(w*.25,0,.90),(w*.44,0,1.08),.09,stone)
 elif kind=='quarry':
  for i in range(7):
   x=rng.uniform(-w*.30,w*.30);y=rng.uniform(-d*.30,d*.30)
   o=box('Hand cut stone block',(x,y,.17+rng.random()*.14),(.32,.23,.30),stone,.027)
   o.rotation_euler[2]=rng.uniform(-.4,.4)
  beam('Quarry lifting beam',(-w*.34,0,.18),(-w*.34,0,1.10),.12,wood)
  beam('Quarry crane',( -w*.34,0,1.08),(w*.12,0,1.08),.09,wood)
 elif kind=='sawmill':
  box('Saw bench',(0,0,.44),(w*.76,d*.43,.14),wood,.02)
  for x in (-w*.31,w*.31):
   for y in (-d*.18,d*.18):
    beam('Saw trestle',(x,y,.1),(x,y,.42),.07,wood)
  for i in range(3):
   beam('Cut logs',(-w*.25,-d*.35+i*.10,.29),(w*.26,-d*.35+i*.10,.29),.14,wood)
  # Blade as an upright disk, distinct from a generic cube.
  blade=cyl('Circular saw blade',(0,0,.59),.31,.02,material('iron','#9EA5AB',.7,.3),24)
  blade.rotation_euler[0]=math.pi/2
  cyl('Blade hub',(0,-.02,.59),.047,.06,accent,10).rotation_euler[0]=math.pi/2
 elif kind=='rabbit_trap':
  box('Woven trap base',(0,0,.09),(w*.74,d*.70,.13),wood,.02)
  for i in range(7):
   x=(-.33+i*.11)*w
   beam('Wicker arch',(x,-d*.28,.14),(x,d*.28,.50),.024,wood)
  box('Trap door',(0,-d*.35,.27),(w*.60,.04,.45),accent,.012)
 elif kind=='gather':
  for i in range(4):
   x=(-.24+i*.16)*w
   cyl('Gathering basket',(x,0,.21),.12,.29,wood,12)
   for j in range(5):
    u=j*math.tau/5
    cone('Gathered herbs',(x+math.cos(u)*.06,math.sin(u)*.055,.44),.045,0,.23,leaf,7)
  beam('Drying rack left',(-w*.32,d*.28,.10),(-w*.32,d*.28,.92),.06,wood)
  beam('Drying rack right',(w*.32,d*.28,.10),(w*.32,d*.28,.92),.06,wood)
  beam('Drying rack beam',(-w*.32,d*.28,.88),(w*.32,d*.28,.88),.06,wood)

def generate(race,kind,outdir):
 bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
 bpy.context.scene.render.engine='BLENDER_EEVEE_NEXT'
 p=PALETTES[race];rng=random.Random(race+':'+kind)
 w,d=SPECIAL_SIZES.get(kind,SAWMILL[race] if kind=='sawmill' else FOOTPRINTS[race].get(kind,(2.3,2.3)))
 if kind in ('chief','hut','store','work','guard'):
  house(kind,race,p,w,d)
 else:utility(kind,race,p,w,d,rng)
 # Convert Blender Z-up to glTF standard Y-up using Blender exporter.
 # World placement / scale is handled by the existing game loader.
 for obj in bpy.context.scene.objects:
  if obj.type=='MESH':
   obj['race']=race;obj['building_kind']=kind
 filepath=outdir/(race+'_'+kind+'.glb')
 bpy.ops.export_scene.gltf(filepath=str(filepath),export_format='GLB',export_apply=True,export_yup=True)
 return {'race':race,'kind':kind,'file':filepath.name,'footprint':[w,d],
         'meshes':sum(o.type=='MESH' for o in bpy.context.scene.objects),
         'bytes':filepath.stat().st_size}
def main():
 argv=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
 output=Path(argv[argv.index('--output')+1]) if '--output' in argv else Path('generated/buildings')
 output.mkdir(parents=True,exist_ok=True)
 index=[]
 for race in RACES:
  for kind in KINDS:
   row=generate(race,kind,output);index.append(row)
   print('[BUILDING]',race,kind,row['bytes'])
 (output/'manifest.json').write_text(json.dumps({'version':1,'count':len(index),'models':index},indent=2),encoding='utf-8')
 print('Done:',len(index),'GLB models in',output)
if __name__=='__main__':main()
