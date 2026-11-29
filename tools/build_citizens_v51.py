from pathlib import Path
import shutil, math, json, struct, zipfile, re, time
import numpy as np
import trimesh
from trimesh.visual.material import PBRMaterial
OUT=Path(__file__).resolve().parents[1]
MOD=OUT/'mmo/models'
MOD.mkdir(parents=True,exist_ok=True)

RACES={
'human':{'skin':(185,132,98),'cloth':(104,88,68),'trim':(184,143,96),'hair':(72,52,36),'accent':(184,160,119)},
'dwarf':{'skin':(180,141,111),'cloth':(83,89,97),'trim':(187,151,82),'hair':(90,57,38),'accent':(173,171,165)},
'elf':{'skin':(199,175,140),'cloth':(64,104,75),'trim':(174,184,105),'hair':(169,143,76),'accent':(119,168,103)},
'dragon':{'skin':(123,83,70),'cloth':(66,64,76),'trim':(186,102,65),'hair':(55,49,60),'accent':(177,88,64)},
'orc':{'skin':(112,138,88),'cloth':(107,73,55),'trim':(180,143,94),'hair':(50,50,37),'accent':(152,115,81)},
'fairy':{'skin':(208,158,174),'cloth':(124,92,155),'trim':(208,177,142),'hair':(143,94,134),'accent':(118,201,187)}
}
SIZE={'human':1.72,'dwarf':1.25,'elf':1.83,'dragon':2.02,'orc':1.88,'fairy':1.07}

# All geometry uses reusable stylized forms with genuine glTF node pivots and glTF AnimationClips.
# GLB files are native 3D models; source generator is bundled for editing/rebuilding.

def rgba(c,a=255):return tuple(int(x)/255 for x in (*c,a))
def mat(c):return PBRMaterial(baseColorFactor=rgba(c), metallicFactor=0,roughnessFactor=.88)
def T(x=0,y=0,z=0):
 m=np.eye(4);m[:3,3]=[x,y,z];return m

def sphere(r=(.2,.2,.2),center=(0,0,0),sub=1):
 mesh=trimesh.creation.icosphere(subdivisions=sub,radius=1)
 mesh.apply_scale(r);mesh.apply_translation(center)
 return mesh

def box(extents,center=(0,0,0)):
 m=trimesh.creation.box(extents=extents);m.apply_translation(center);return m

def cylinder(rad,height,center=(0,0,0),sections=8):
 m=trimesh.creation.cylinder(rad,height,sections=sections);m.apply_translation(center);return m

def cone(rad,height,center=(0,0,0),sections=8):
 m=trimesh.creation.cone(rad,height,sections=sections);m.apply_translation((center[0],center[1]-height/2,center[2]));return m

def rod(a,b,r,sections=8):
 a=np.array(a,float);b=np.array(b,float);v=b-a;h=np.linalg.norm(v)
 m=trimesh.creation.cylinder(r,h,sections=sections)
 if h>0:m.apply_transform(trimesh.geometry.align_vectors([0,0,1],v/h)) # cylinder axis z
 m.apply_translation((a+b)/2)
 return m

class Person:
 def __init__(self,race,kind):
  self.race=race;self.kind=kind;self.colors=RACES[race];self.scene=trimesh.Scene();self.n=0
  self.h=SIZE[race]*(0.59 if kind.startswith('child_') else 0.93 if kind=='female' else 1)
  self.s=self.h/1.72
  self.shoulder=.29*(.79 if kind.startswith('child_') else .80 if kind=='female' else 1.05)*self.s
  self.waist=.88*self.s;self.armlen=.49*self.s;self.leglen=.68*self.s
  self.joints={}
  for name,position,parent in [
   ('Core',(0,0,0),'world'),('Torso',(0,self.waist,0),'Core'),
   ('Head',(0,.48*self.s,0),'Torso'),('Arm_L',(-self.shoulder,.42*self.s,0),'Torso'),
   ('Arm_R',(self.shoulder,.42*self.s,0),'Torso'),
   ('Leg_L',(-.15*self.s,.77*self.s,0),'Core'),('Leg_R',(.15*self.s,.77*self.s,0),'Core'),
   ('Wing_L',(-.16*self.s,.37*self.s,-.18*self.s),'Torso'),('Wing_R',(.16*self.s,.37*self.s,-.18*self.s),'Torso'),
   ('Tail',(0,.72*self.s,-.1*self.s),'Core'),
  ]:
   self.scene.graph.update(frame_to=name,frame_from=parent,matrix=T(*position));self.joints[name]=position
  self.colors['skin2']=tuple(min(255,int(c*1.12)) for c in self.colors['skin'])
 def add(self,joint,mesh,color,name):
  self.n+=1;mesh.visual.material=mat(self.colors.get(color,color) if isinstance(color,str) else color)
  self.scene.add_geometry(mesh,node_name=f'{joint}_{name}_{self.n}',parent_node_name=joint)
 def sph(self,j,r,c,col,name,sub=1):self.add(j,sphere(tuple(v*self.s for v in r),tuple(v*self.s for v in c),sub),col,name)
 def cube(self,j,e,c,col,name):self.add(j,box(tuple(v*self.s for v in e),tuple(v*self.s for v in c)),col,name)
 def cyl(self,j,r,h,c,col,name):self.add(j,cylinder(r*self.s,h*self.s,tuple(v*self.s for v in c)),col,name)
 def stick(self,j,a,b,r,col,name):self.add(j,rod(tuple(v*self.s for v in a),tuple(v*self.s for v in b),r*self.s),col,name)
 def variant(self,kind):
  # The visuals encode adult/child body proportions, not a server-side gender field.
  body_col='cloth';skin='skin';trim='trim';hair='hair'
  self.sph('Torso',(.29,.38,.20),(0,.14,0),body_col,'tunic',2)
  self.sph('Torso',(.33,.11,.21),(0,-.10,.01),trim,'belt')
  self.cube('Torso',(.12,.08,.23),(.04,-.10,.01),(95,70,44),'buckle')
  if kind in ('female','child_female'):
   self.add('Torso',cone(.29*self.s,.58*self.s,(0,-.23*self.s,0),10),body_col,'skirt')
   self.sph('Torso',(.37,.13,.23),(0,.08,-.01),trim,'shoulder_shawl')
  else:
   self.sph('Torso',(.30,.20,.21),(0,-.18,.01),body_col,'lower_tunic')
   if kind=='male':self.sph('Torso',(.34,.10,.24),(0,.43,-.01),trim,'collar')
  for side,j in [(-1,'Arm_L'),(1,'Arm_R')]:
   self.sph(j,(.12,.28,.13),(0,-.23,0),body_col,'sleeve')
   self.sph(j,(.11,.12,.11),(0,-.51,0),skin,'hand')
   self.sph(j,(.16,.11,.15),(0,-.03,0),trim,'cuff')
  for j in ('Leg_L','Leg_R'):
   self.sph(j,(.135,.35,.15),(0,-.37,0),body_col,'trousers')
   self.sph(j,(.16,.13,.22),(0,-.66,.08),(80,65,48),'shoe')
  self.sph('Head',(.225,.255,.205),(0,.17,.035),skin,'face',2)
  self.sph('Head',(.21,.17,.20),(0,.36,-.03),hair,'hair_cap',2)
  for x in [-.09,.09]:
   self.sph('Head',(.033,.039,.025),(x,.20,.231),(24,31,34),'eye')
   self.sph('Head',(.015,.016,.009),(x-.01,.213,.255),(240,238,216),'eye_glint')
  self.sph('Head',(.055,.058,.07),(0,.105,.23),skin2 if False else 'skin2','nose')
  if kind=='male':
   self.sph('Head',(.10,.045,.045),(0,.028,.245),hair,'beard_small')
   if self.race=='dwarf':
    self.sph('Head',(.19,.21,.105),(0,-.045,.20),hair,'full_beard')
    for x in (-.11,0,.11):self.stick('Head',(x,.02,.28),(x,-.22,.25),.025,trim,'beard_braid')
  elif kind=='female':
   for x in (-.19,.19):self.sph('Head',(.075,.22,.11),(x,.12,-.055),hair,'long_hair')
  elif kind=='child_female':
   # Two braids, fabric ties and a light leaf-patterned overshirt. Distinct from adult.
   for x in (-.185,.185):
    self.sph('Head',(.065,.18,.085),(x,.08,-.075),hair,'child_braid')
    self.sph('Head',(.083,.048,.077),(x,-.05,-.08),trim,'braid_tie')
   self.sph('Head',(.18,.072,.16),(0,.40,-.03),hair,'child_hairline')
   self.sph('Torso',(.33,.10,.225),(0,-.28,0),self.colors['accent'],'child_tunic_hem')
   self.cube('Torso',(.10,.18,.032),(0,.15,.21),self.colors['accent'],'child_dress_stitch')
  elif kind=='child_male':
   # Short-cropped hair and a small fur vest, not a scaled-down adult.
   self.sph('Head',(.20,.07,.17),(0,.43,-.01),hair,'child_short_hair')
   self.sph('Head',(.08,.07,.08),(-.11,.41,.13),hair,'child_fringe')
   self.sph('Torso',(.32,.23,.235),(0,.16,.01),self.colors['accent'],'child_vest')
   self.cube('Torso',(.08,.19,.035),(0,.14,.245),trim,'child_vest_seam')
  else:self.sph('Head',(.11,.12,.10),(0,.38,-.1),hair,'short_hair')
  if self.race=='elf':
   for x in (-1,1):self.sph('Head',(.145,.055,.05),(.26*x,.18,.01),skin2 if False else 'skin2','pointed_ear')
  elif self.race=='dwarf':
   self.sph('Head',(.16,.11,.18),(0,.40,-.03),trim,'helmet_band')
  elif self.race=='dragon':
   for x in (-1,1):
    self.add('Head',cone(.065*self.s,.34*self.s,(x*.13*self.s,.47*self.s,-.11*self.s)),(199,167,119),'horn')
   for z in range(3):self.sph('Tail',(.09,.10,.14),(0,-.06,-.21-z*.15),skin,'tail_scale')
  elif self.race=='orc':
   for x in (-.12,.12):self.add('Head',cone(.046*self.s,.13*self.s,(x*self.s,.035*self.s,.26*self.s)),(218,205,163),'tusk')
   self.sph('Head',(.25,.095,.15),(0,.38,-.03),hair,'short_mohawk')
  elif self.race=='fairy':
   for j,sign in [('Wing_L',-1),('Wing_R',1)]:
    self.sph(j,(.18,.37,.045),(.10*sign,.14,-.12),self.colors['accent'],'wing_glow',2)
    self.sph(j,(.17,.23,.036),(.12*sign,-.20,-.11),(218,228,237),'wing_lower')
  # job outfits baked in GLB as optional scene-node groups; visibility chosen by job.
  self.outfit('work',self._outfit_work)
  self.outfit('hunter',self._outfit_hunter)
  self.outfit('scholar',self._outfit_scholar)
  self.outfit('farmer',self._outfit_farmer)
  self.outfit('fisher',self._outfit_fisher)
  self.outfit('breeder',self._outfit_breeder)
  self.outfit('miner',self._outfit_miner)
  self.outfit('woodcutter',self._outfit_woodcutter)
  for tag in ('work','hunter','scholar','farmer','fisher','breeder','miner','woodcutter'):
   self.handtool(tag)
 def handtool(self,tag):
  g='Tool_'+tag
  self.scene.graph.update(frame_from='Arm_R',frame_to=g,matrix=T(0,-.47*self.s,.10*self.s))
  if tag=='woodcutter':
   self.stick(g,(0,-.15,0),(.04,.44,0),.035,'hair','axe_handle')
   self.cube(g,(.29,.19,.09),(.15,.36,0),(139,142,140),'axe_head')
  elif tag=='miner':
   self.stick(g,(0,-.12,0),(0,.43,0),.037,'hair','pick_shaft')
   self.stick(g,(-.27,.39,0),(.32,.44,0),.075,(137,146,153),'pick_head')
  elif tag=='hunter':
   self.stick(g,(0,-.21,.04),(.08,.98,.04),.026,'hair','spear_shaft')
   self.add(g,cone(.085*self.s,.26*self.s,(.08*self.s,1.05*self.s,.04*self.s)),(166,169,158),'spear_tip')
  elif tag=='farmer':
   self.stick(g,(0,-.27,0),(.08,.81,0),.029,'hair','hoe_shaft')
   self.cube(g,(.34,.075,.09),(.24,.76,0),(147,139,112),'hoe_head')
  elif tag=='fisher':
   self.stick(g,(0,-.25,0),(.26,1.17,0),.023,(173,142,98),'fishing_rod')
   self.stick(g,(.26,1.17,0),(.41,.44,.03),.008,(206,206,184),'fishing_line')
  elif tag=='breeder':
   self.stick(g,(0,-.28,0),(.06,.91,0),.038,(150,111,70),'herding_staff')
   self.sph(g,(.10,.09,.10),(.06,.93,0),(171,131,75),'staff_knob')
  elif tag=='scholar':
   self.cyl(g,.09,.34,(0,.02,0),(205,176,112),'scroll')
   self.sph(g,(.11,.03,.11),(0,.19,0),(164,99,51),'scroll_cap')
  else:
   self.stick(g,(0,-.17,0),(.02,.30,0),.041,'hair','hammer_shaft')
   self.cube(g,(.29,.14,.12),(.02,.30,0),(124,125,133),'hammer_head')
 def outfit(self,tag,fn):
  g='Outfit_'+tag
  self.scene.graph.update(frame_from='Torso',frame_to=g,matrix=np.eye(4))
  fn(g)
 def _outfit_work(self,g):
  self.cube(g,(.36,.41,.13),(0,-.08,.24),(158,121,88),'leather_apron')
  self.cube(g,(.10,.28,.12),(.25,-.14,.20),self.colors['accent'],'tool_pouch')
 def _outfit_hunter(self,g):
  self.sph(g,(.29,.35,.045),(0,.14,-.24),(91,89,58),'cloak')
  for z in range(3):self.stick(g,(.23,.33,-.18+z*.06),(.24,.57,-.18+z*.06),.015,(169,130,81),'arrows')
 def _outfit_scholar(self,g):
  self.sph(g,(.34,.40,.22),(0,-.03,0),(88,82,141),'robe')
  self.cube(g,(.23,.08,.08),(.20,.17,.22),(207,170,102),'scroll')
 def _outfit_farmer(self,g):
  self.cyl(g,.37,.08,(0,.63,0),(195,165,94),'straw_hat')
  self.add(g,cone(.30*self.s,.22*self.s,(0,.76*self.s,0)),(176,143,83),'hat_crown')
 def _outfit_fisher(self,g):
  self.sph(g,(.30,.10,.20),(0,.18,.07),(84,122,135),'blue_scarf')
  self.cube(g,(.23,.27,.11),(.26,-.12,.15),(143,121,95),'net_bag')
 def _outfit_breeder(self,g):
  self.cube(g,(.19,.24,.14),(-.28,-.04,.10),(154,123,87),'fodder_pouch')
  self.stick(g,(-.31,.10,-.04),(.22,.37,.10),.026,(184,152,91),'rope')
 def _outfit_miner(self,g):
  self.sph(g,(.30,.08,.24),(0,.43,-.02),(80,81,91),'mining_helmet')
  self.cube(g,(.12,.12,.05),(0,.42,.26),(224,194,100),'headlamp')
 def _outfit_woodcutter(self,g):
  self.sph(g,(.32,.08,.23),(0,.36,.02),(148,91,64),'shoulder_harness')
  self.cube(g,(.20,.17,.12),(-.28,-.13,.14),(115,76,45),'axe_pouch')
 def export(self,path):
  data=self.scene.export(file_type='glb')
  data=add_animations(data)
  path.write_bytes(data)
  return len(data)

# glTF 2.0 animation tracks targeting real transform nodes (not scene-level bobbing).
# Four independent clips are baked and loopable: Idle, Walk, Work, Sleep.

def pack_glb(j,buf):
 raw=json.dumps(j,separators=(',',':'),ensure_ascii=False).encode('utf-8');raw+=b' ' *((-len(raw))%4)
 buf+=b'\0' *((-len(buf))%4)
 total=12+8+len(raw)+8+len(buf)
 return b'glTF'+struct.pack('<II',2,total)+struct.pack('<I4s',len(raw),b'JSON')+raw+struct.pack('<I4s',len(buf),b'BIN\0')+buf

def unglb(data):
 assert data[:4]==b'glTF'
 jl,jtyp=struct.unpack_from('<I4s',data,12);assert jtyp==b'JSON'
 j=json.loads(data[20:20+jl]);p=20+jl;bl,btyp=struct.unpack_from('<I4s',data,p);assert btyp==b'BIN\0'
 return j,bytearray(data[p+8:p+8+bl])

def axis_quat(a,axis='x'):
 return [math.sin(a/2) if axis=='x' else 0,math.sin(a/2) if axis=='y' else 0,math.sin(a/2) if axis=='z' else 0,math.cos(a/2)]

def add_animations(data):
 j,b=unglb(data);idx={n.get('name'):i for i,n in enumerate(j['nodes'])}
 for target in ['Head','Torso','Arm_L','Arm_R','Leg_L','Leg_R','Wing_L','Wing_R','Tail']:
  if target in idx:
   node=j['nodes'][idx[target]]; M=np.array(node.pop('matrix',np.eye(4).reshape(-1).tolist()),float).reshape(4,4).T
   node['translation']=[float(x) for x in M[:3,3]]
   node['rotation']=[0,0,0,1];node['scale']=[1,1,1]
 j.setdefault('animations',[])
 def accessor(array,componentType,typ):
  nonlocal b
  arr=np.asarray(array,dtype='<f4' if componentType==5126 else '<u2');raw=arr.tobytes();p=len(b);b.extend(raw);b.extend(b'\0'*((-len(b))%4))
  view=len(j['bufferViews']);j['bufferViews'].append({'buffer':0,'byteOffset':p,'byteLength':len(raw)})
  acc=len(j['accessors']);j['accessors'].append({'bufferView':view,'componentType':componentType,'count':int(len(arr)),'type':typ})
  return acc
 clips={'Idle':(2.4,{'Head':[.015,-.03,.02,.0,.015], 'Arm_L':[.01,.04,.01,-.02,.01],'Arm_R':[-.02,-.05,-.015,.01,-.02], 'Torso':[.0,.03,.0,-.02,.0], 'Wing_L':[-.06,.08,.10,.04,-.06],'Wing_R':[.06,-.08,-.10,-.04,.06]}),
        'Walk':(.90,{'Arm_L':[.55,0,-.55,0,.55], 'Arm_R':[-.55,0,.55,0,-.55], 'Leg_L':[-.49,0,.49,0,-.49],'Leg_R':[.49,0,-.49,0,.49], 'Head':[-.035,0,.045,0,-.035],'Torso':[.04,0,-.04,0,.04], 'Wing_L':[.13,.20,.26,.20,.13], 'Wing_R':[-.13,-.20,-.26,-.20,-.13]}),
        'Work':(1.4,{'Arm_L':[-.35,-.65,-.2,-.55,-.35], 'Arm_R':[-.65,-1.05,-.45,-1.05,-.65], 'Leg_L':[-.07,0,.05,0,-.07], 'Leg_R':[.05,0,-.07,0,.05], 'Head':[.12,.19,.12,.17,.12], 'Torso':[.13,.21,.13,.18,.13]}),
        'Sleep':(3.1,{'Head':[.14,.13,.14,.15,.14], 'Torso':[.12,.16,.12,.16,.12], 'Arm_L':[.11,.12,.13,.12,.11], 'Arm_R':[-.11,-.12,-.13,-.12,-.11]})}
 for name,(duration,track) in clips.items():
  animation={'name':name,'samplers':[],'channels':[]}
  times=[0,duration*.25,duration*.5,duration*.75,duration]
  ti=accessor(times,5126,'SCALAR');j['accessors'][ti]['min']=[0];j['accessors'][ti]['max']=[duration]
  for node,vals in track.items():
   if node not in idx:continue
   outputs=[axis_quat(v) for v in vals]
   oi=accessor(outputs,5126,'VEC4')
   si=len(animation['samplers']);animation['samplers'].append({'input':ti,'output':oi,'interpolation':'LINEAR'})
   animation['channels'].append({'sampler':si,'target':{'node':idx[node],'path':'rotation'}})
  j['animations'].append(animation)
 j['buffers'][0]['byteLength']=len(b)
 j.setdefault('asset',{}).setdefault('generator','METROPOLIS ORIGINS V51 - child boy and girl rig build')
 return pack_glb(j,bytes(b))

stats=[]
for race in RACES:
 for variant in ['child_male','child_female']:
  p=Person(race,variant);p.variant(variant)
  path=MOD/f'{race}_citizen_{variant}.glb';n=p.export(path)
  stats.append({'race':race,'variant':variant,'bytes':n})
print('Citizens generated:',len(stats),'total KiB',sum(x['bytes'] for x in stats)//1024,flush=True)
