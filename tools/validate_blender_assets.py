#!/usr/bin/env python3
"""Check Blender export inventory and basic GLB integrity without optional dependencies."""
import argparse
import json
import struct
from pathlib import Path
RACES=('human','dwarf','elf','dragon','orc','fairy')
BUILDINGS=('chief','hut','store','work','pen','port','palisade','guard','fire','farm','gather','decor','sawmill','quarry','reservoir')
VARIANTS=('male','female','child_male','child_female')
NATURE=('broadleaf','conifer','sapling','boulder','bush','flowers','reeds','grass_clump')
ANIMALS=('rabbit','deer','boar','wolf','cow','bull','horse','sheep','goat','chicken')
VILLAGE_ANIMALS=('rabbit','pig','cow','bull','horse','unicorn')
def expected():
 return ([f'models/{r}_citizen_{v}.glb' for r in RACES for v in VARIANTS]
  +[f'models/{r}_{b}.glb' for r in RACES for b in BUILDINGS]
  +[f'environment/{n}.glb' for n in NATURE]
  +[f'animals/{a}.glb' for a in ANIMALS]
  +[f'animals/village_{a}.glb' for a in VILLAGE_ANIMALS]
  +['environment/water_tile.glb']
  +[f'models/fairy_{kind}_level_{n}.glb' for kind in ('hut','chief','reservoir','gather','work','store','quarry','pen','port','boat','fire','farm','sawmill','palisade','guard') for n in range(1,6)]
  +[f'models/fairy_citizen_v2_{v}.glb' for v in VARIANTS])
def validate(path):
 content=path.read_bytes()
 if len(content)<32 or content[:4]!=b'glTF':return False,'invalid GLB signature'
 version,size=struct.unpack_from('<II',content,4)
 if version!=2 or size!=len(content):return False,'invalid GLB version/length'
 jlen,jtype=struct.unpack_from('<I4s',content,12)
 if jtype!=b'JSON':return False,'missing JSON chunk'
 try:
  model=json.loads(content[20:20+jlen])
 except Exception as e:return False,'corrupted glTF JSON: '+str(e)
 if not model.get('meshes'):return False,'no visible meshes'
 if not model.get('materials'):return False,'no materials'
 if path.name.startswith('fairy_work_level_') and not any(n.get('name')=='FairyAlchemyWorkshop' for n in model.get('nodes',[])):
  return False,'missing fairy alchemy workshop mesh'
 for kind,mesh in (('palisade','FairyBloomPalisade'),('guard','FairyLeafWatchtower')):
  if path.name.startswith(f'fairy_{kind}_level_') and not any(n.get('name')==mesh for n in model.get('nodes',[])):
   return False,'missing fairy watchtower or palisade geometry'
 if path.name.startswith('fairy_sawmill_level_'):
  nodes={n.get('name') for n in model.get('nodes',[]) if 'mesh' in n}
  if not {'FairyMagicSawmill','MagicLumberGlow'} <= nodes or not any(any(m.get('emissiveFactor',[])) for m in model['materials']):
   return False,'missing magical sawmill or glowing timber'
 if path.name.startswith('fairy_farm_level_') and not any(n.get('name')=='FairyCultivationBeds' for n in model.get('nodes',[])):
  return False,'missing fairy cultivation bed geometry'
 if path.name.startswith('fairy_fire_level_'):
  nodes={n.get('name') for n in model.get('nodes',[]) if 'mesh' in n}
  if not {'FairyPetalHearth','FairyHearthFlame'} <= nodes or not any(any(m.get('emissiveFactor',[])) for m in model['materials']):
   return False,'missing fairy hearth or emissive flame'
 for kind,mesh in (('port','FairyLeafDock'),('boat','FairyCarriedBoat')):
  if path.name.startswith(f'fairy_{kind}_level_') and not any(n.get('name')==mesh for n in model.get('nodes',[])):
   return False,'missing fairy port or carried boat geometry'
 if path.name.startswith('fairy_pen_level_') and not any(n.get('name')=='FairyGardenPen' for n in model.get('nodes',[])):
  return False,'missing fairy pen geometry'
 if path.name.startswith('fairy_quarry_level_'):
  nodes={n.get('name') for n in model.get('nodes',[]) if 'mesh' in n}
  colors={tuple(m['emissiveFactor']) for m in model['materials'] if any(m.get('emissiveFactor',[]))}
  if not {'FairyCrystalQuarry','QuarryCrystals'} <= nodes or len(colors)<6:
   return False,'missing quarry geometry or multicolored emissive crystals'
 if path.name.startswith('fairy_store_level_'):
  nodes={n.get('name') for n in model.get('nodes',[]) if 'mesh' in n}
  expected={'FairyLeafStore'}|{f'Stock_{key}_{rank:02d}' for key in ('wood','stone','food','knowledge') for rank in range(1,13)}
  if not expected <= nodes:return False,'missing fairy leaf storage geometry'
 if path.name.startswith('fairy_gather_level_'):
  if not any(n.get('name')=='FairyMushroomField' for n in model.get('nodes',[])):
   return False,'missing fairy mushroom field mesh'
  if sum(any(m.get('emissiveFactor',[])) for m in model['materials'])<2:
   return False,'missing mushroom luminescence materials'
 if path.name.startswith('fairy_citizen_v2_'):
  nodes={n.get('name') for n in model.get('nodes',[])}
  actions={a.get('name') for a in model.get('animations',[])}
  if not {'CitizenRig','Wings_Left','Wings_Right','Arm_Left','Arm_Right','Leg_Left','Leg_Right'} <= nodes:
   return False,'missing fairy joints'
  if actions!={'Idle','Walk','Work','Sleep'}:
   return False,'expected Idle, Walk, Work and Sleep'
 if path.name.startswith('fairy_reservoir_level_'):
  nodes={n.get('name'):n for n in model.get('nodes',[])}
  liquid=nodes.get('ReservoirWater',{})
  meshes=model['meshes']
  water_mesh=meshes[liquid['mesh']] if 'mesh' in liquid else {}
  if 'LilyBasin' not in nodes or water_mesh.get('extras',{}).get('targetNames')!=['Fill20','Fill40','Fill60','Fill80','Fill100']:
   return False,'missing reservoir water morph targets'
 return True,{'bytes':len(content),'meshes':len(model['meshes']),'materials':len(model['materials']),'animations':len(model.get('animations',[]))}
if __name__=='__main__':
 parser=argparse.ArgumentParser()
 parser.add_argument('directory',type=Path)
 args=parser.parse_args()
 failures=[];inventory={}
 for rel in expected():
  p=args.directory/rel
  if not p.exists():failures.append(rel+': missing');continue
  ok,result=validate(p)
  if not ok:failures.append(rel+': '+result)
  elif '_citizen_' in rel and result['animations']<4:
   failures.append(rel+': four character animation clips required (Idle/Walk/Work/Sleep)')
  elif rel.startswith('models/fairy_chief_level_') and result['animations']!=1:
   failures.append(rel+': one looping tree habitat animation is required')
  else:inventory[rel]=result
 manifest={'version':1,'generator':'Blender procedural asset factory','count':len(inventory),'assets':inventory}
 (args.directory/'assets-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
 print('Validated GLB:',len(inventory),'/',len(expected()))
 for e in failures:print('FAILED',e)
 if failures:raise SystemExit(1)
