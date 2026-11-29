#!/usr/bin/env python3
"""Metropolis Origins — Blender asset factory.
Blender 4.x: blender -b --python tools/blender_asset_factory.py -- --output mmo
Produces glTF 2.0 GLB assets for six civilizations, environment, fauna and water.
This is a non-destructive staging exporter. Review assets before replacing production GLBs.
"""
import bpy
import math
import random
import sys
import argparse
from pathlib import Path
from mathutils import Vector

RACES={
 'human': {'wall':(0.65,0.51,0.35,1),'roof':(0.34,0.25,0.19,1),'trim':(0.48,0.30,0.17,1),'skin':(0.83,0.59,0.43,1)},
 'dwarf': {'wall':(0.42,0.44,0.43,1),'roof':(0.31,0.34,0.37,1),'trim':(0.69,0.46,0.22,1),'skin':(0.84,0.59,0.44,1)},
 'elf': {'wall':(0.38,0.52,0.34,1),'roof':(0.24,0.43,0.28,1),'trim':(0.68,0.54,0.32,1),'skin':(0.89,0.71,0.52,1)},
 'dragon': {'wall':(0.32,0.29,0.34,1),'roof':(0.40,0.19,0.16,1),'trim':(0.71,0.39,0.23,1),'skin':(0.53,0.35,0.31,1)},
 'orc': {'wall':(0.41,0.32,0.26,1),'roof':(0.24,0.23,0.20,1),'trim':(0.61,0.43,0.27,1),'skin':(0.43,0.59,0.35,1)},
 'fairy': {'wall':(0.65,0.54,0.70,1),'roof':(0.62,0.26,0.54,1),'trim':(0.87,0.72,0.37,1),'skin':(0.92,0.72,0.77,1)}
}
BUILDINGS=('chief','hut','store','work','pen','port','palisade','guard','fire','farm','gather','decor','sawmill','quarry','reservoir')
ANIMALS=('rabbit','deer','boar','wolf','cow','bull','horse','sheep','goat','chicken')
VEGETATION=('broadleaf','conifer','sapling','boulder','bush','flowers','reeds','grass_clump')
MATS={}

def material(name,color,metallic=0,roughness=.83,alpha=1):
 key=(name,tuple(color),metallic,roughness,alpha)
 if key in MATS:return MATS[key]
 m=bpy.data.materials.new(name)
 m.diffuse_color=color
 m.use_nodes=True
 p=m.node_tree.nodes.get('Principled BSDF')
 p.inputs['Base Color'].default_value=color
 p.inputs['Metallic'].default_value=metallic
 p.inputs['Roughness'].default_value=roughness
 if alpha<1:
  p.inputs['Alpha'].default_value=alpha
  if hasattr(m,'surface_render_method'): m.surface_render_method='DITHERED'
  elif hasattr(m,'blend_method'): m.blend_method='BLEND'
 MATS[key]=m
 return m

def reset():
 bpy.ops.object.select_all(action='SELECT')
 bpy.ops.object.delete(use_global=False)

def finish(obj,name,mat=None,smooth=True,bevel=0):
 obj.name=name
 if mat:obj.data.materials.append(mat)
 if bevel:
  mod=obj.modifiers.new('Softened edges','BEVEL');mod.width=bevel;mod.segments=2
  mod2=obj.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
 if smooth and obj.type=='MESH':
  for polygon in obj.data.polygons:polygon.use_smooth=True
 return obj

def ellipsoid(name,at,scale,mat,segments=16,rings=12):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=segments,ring_count=rings,location=at)
 o=bpy.context.object;o.scale=scale
 return finish(o,name,mat)

def cylinder(name,at,radius,depth,mat,vertices=12):
 bpy.ops.mesh.primitive_cylinder_add(vertices=vertices,radius=radius,depth=depth,location=at)
 return finish(bpy.context.object,name,mat,True,.035)

def cone(name,at,rad1,rad2,depth,mat,vertices=12):
 bpy.ops.mesh.primitive_cone_add(vertices=vertices,radius1=rad1,radius2=rad2,depth=depth,location=at)
 return finish(bpy.context.object,name,mat)

def rounded(name,at,scale,mat):
 bpy.ops.mesh.primitive_cube_add(size=1,location=at)
 o=bpy.context.object;o.dimensions=scale
 bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 return finish(o,name,mat,False,min(scale)*.15)

def tube(name,points,radius,mat):
 curve=bpy.data.curves.new(name,'CURVE');curve.dimensions='3D';curve.resolution_u=16
 curve.bevel_depth=radius;curve.bevel_resolution=3
 spline=curve.splines.new('BEZIER');spline.bezier_points.add(len(points)-1)
 for b,point in zip(spline.bezier_points,points):
  b.co=point;b.handle_left_type='AUTO';b.handle_right_type='AUTO'
 o=bpy.data.objects.new(name,curve);bpy.context.collection.objects.link(o)
 o.data.materials.append(mat);return o

def group(name):
 ob=bpy.data.objects.new(name,None);bpy.context.collection.objects.link(ob)
 return ob

def parent_all(root):
 for ob in list(bpy.context.scene.objects):
  if ob is not root and ob.parent is None:ob.parent=root

def export(path):
 path.parent.mkdir(parents=True,exist_ok=True)
 bpy.ops.object.select_all(action='SELECT')
 bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',export_apply=True,export_yup=True,export_animations=True)
 print('EXPORTED',path)

def colors(race):
 p=RACES[race]
 return {k:material(race+'_'+k,v) for k,v in p.items()}

def animate_character(root):
 """Four small seamless Blender actions, exported as named glTF clips.
 Keeps the geometry lightweight. Full limb rigs can replace them later."""
 original_location=root.location.copy()
 original_rotation=root.rotation_euler.copy()
 actions={
  'Idle':[(1,0,0),(12,.014,.006),(24,0,0),(36,-.008,-.006),(48,0,0)],
  'Walk':[(1,0,-.045),(7,.035,.035),(13,0,.045),(19,.035,-.035),(25,0,-.045)],
  'Work':[(1,0,-.035),(8,-.012,.045),(16,.025,-.03),(24,0,-.035)],
  'Sleep':[(1,0,0),(16,.008,.006),(32,0,0)]
 }
 root.animation_data_create()
 for name,keyframes in actions.items():
  action=bpy.data.actions.new(name+'_'+root.name)
  root.animation_data.action=action
  for frame,height,sway in keyframes:
   root.location=(original_location.x,original_location.y,original_location.z+height)
   root.rotation_euler=(original_rotation.x,original_rotation.y,original_rotation.z+sway)
   root.keyframe_insert(data_path='location',frame=frame,group='Body')
   root.keyframe_insert(data_path='rotation_euler',frame=frame,group='Body')
  track=root.animation_data.nla_tracks.new()
  track.name=name
  strip=track.strips.new(name,1,action)
  strip.action_frame_start=1
  strip.action_frame_end=keyframes[-1][0]
  strip.repeat=1.0
  strip.extrapolation='NOTHING'
 root.animation_data.action=None
 root.location=original_location
 root.rotation_euler=original_rotation
 bpy.context.scene.frame_set(1)

def villager(race,variant):
 reset();rand=random.Random(race+variant)
 m=colors(race);is_child='child' in variant;female=variant.endswith('female')
 skin=m['skin'];cloth=m['wall'];leather=m['roof'];trim=m['trim']
 hair=material('hair_'+race,(.39,.22,.11,1) if race!='elf' else (.72,.59,.32,1))
 eye=material('eye',(0.13,.14,.12,1),roughness=.28)
 boot=material('boot',(.18,.13,.09,1))
 head_y=1.44 if race=='dwarf' else 1.65
 body_height=.72 if race=='dwarf' else .87
 width=.47 if race=='dwarf' else .35
 ellipsoid('tailored_tunic',(0,0,1.01),(width,.31,body_height*.69),cloth)
 ellipsoid('belt',(0,0,.81),(width*1.03,.33,.09),leather)
 rounded('belt_buckle',(0,-.339,.82),(.20,.07,.17),trim)
 for sign in (-1,1):
  x=sign*width*.47
  ellipsoid('leg',(x,0,.47),(.16,.18,.36),cloth)
  ellipsoid('leather_boot',(x,-.06,.20),(.20,.28,.22),boot)
  ellipsoid('shoulder',(sign*(width+.08),0,1.29),(.22,.22,.21),trim)
  ellipsoid('arm',(sign*(width+.13),0,1.03),(.17,.18,.32),cloth)
  ellipsoid('glove',(sign*(width+.15),-.015,.77),(.17,.19,.16),leather)
 ellipsoid('face',(0,-.04,head_y),(.32,.28,.32),skin)
 ellipsoid('nose',(0,-.335,head_y-.08),(.10,.12,.12),skin)
 for sign in (-1,1):
  ellipsoid('ear',(sign*.32,0,head_y),(.10,.10,.13),skin)
  ellipsoid('eye',(sign*.14,-.300,head_y+.055),(.045,.018,.052),eye)
  ellipsoid('eyebrow',(sign*.14,-.297,head_y+.15),(.135,.035,.038),hair)
 ellipsoid('hair_cap',(0,.05,head_y+.27),(.325,.28,.13),hair)
 if race=='dwarf':
  ellipsoid('broad_beard',(0,-.24,head_y-.29),(.29,.19,.30),hair)
  for sign in (-1,1):
   tube('beard_braid',[(sign*.18,-.34,head_y-.14),(sign*.22,-.38,head_y-.37),(sign*.22,-.32,head_y-.63)],.067,hair)
   ellipsoid('beard_ring',(sign*.22,-.32,head_y-.59),(.08,.08,.055),trim)
 elif race=='elf':
  for sign in (-1,1):cone('pointed_ear',(sign*.39,0,head_y+.07),.13,.01,.25,skin)
 elif race=='orc':
  for sign in (-1,1):cone('tusk',(sign*.17,-.29,head_y-.19),.062,.003,.17,material('ivory',(.91,.82,.65,1)))
 elif race=='dragon':
  for sign in (-1,1):cone('horn',(sign*.20,.09,head_y+.50),.10,.004,.38,trim)
  for i in range(5):cone('back_spike',(0,.29,head_y+.13-i*.29),.12,.0,.20,trim)
 elif race=='fairy':
  wing=material('wing',(0.66,.86,.92,.72),roughness=.29,alpha=.72)
  for sign in (-1,1):
   o=ellipsoid('translucent_wing',(sign*.42,.23,1.44),(.28,.055,.48),wing)
   o.rotation_euler[1]=sign*.32
 if female:
  for sign in (-1,1):tube('side_hair',[(sign*.23,-.04,head_y+.24),(sign*.28,.03,head_y-.19)],.08,hair)
 if race=='dwarf':ellipsoid('miner_cap',(0,-.015,head_y+.34),(.38,.29,.12),leather)
 else:ellipsoid('collar',(0,0,1.40),(.34,.32,.11),trim)
 root=group('Character_'+race+'_'+variant);parent_all(root)
 if is_child:root.scale=(.72,.72,.72)
 animate_character(root)
 return root

def building(race,kind):
 reset();rand=random.Random(race+kind)
 m=colors(race);wall=m['wall'];roof=m['roof'];trim=m['trim']
 wood=material('structure_wood',(.35,.22,.12,1))
 stone=material('structure_stone',(.40,.42,.42,1))
 green=material('foliage',(.24,.43,.20,1))
 water=material('water',(0.15,.42,.54,1),roughness=.28)
 if kind=='fire':
  for n in range(8):
   a=n*math.tau/8
   ellipsoid('camp_stone',(math.cos(a)*.56,math.sin(a)*.56,.13),(.23,.18,.15),stone)
  for a in range(0,360,60):
   t=math.radians(a)
   o=cylinder('burning_log',(math.cos(t)*.18,math.sin(t)*.18,.27),.11,.75,wood)
   o.rotation_euler=(.18,math.pi/2,t)
  cone('flame',(0,0,.57),.22,.01,.79,material('flame',(1,.35,.035,1)))
 elif kind=='farm':
  rounded('earth_bed',(0,0,.07),(3.1,2.4,.15),wall)
  for i in range(5):
   for j in range(4):
    cone('crop',((i-2)*.49,(j-1.5)*.49,.34),.115,.005,.48,green)
 elif kind=='reservoir':
  cylinder('stone_cistern_wall',(0,0,.68),1.0,1.35,wall,20)
  cylinder('dark_inner_water',(0,0,1.35),.86,.08,water,20)
  for i in range(12):
   angle=i*math.tau/12
   cylinder('rim_stone',(math.cos(angle)*.95,math.sin(angle)*.95,1.42),.15,.18,stone,8)
  cylinder('rain_collector',(0,0,1.66),.22,.42,trim)
 elif kind=='quarry':
  for i in range(10):
   angle=i*2.39;r=.35+(i%3)*.42
   ellipsoid('rock_vein',(math.cos(angle)*r,math.sin(angle)*r,.21+(i%3)*.17),(.45,.34,.31),stone,10,7)
  for sign in (-1,1):cylinder('derrick_support',(sign*.82,0,1.15),.12,2.3,wood,10)
  rounded('derrick_crossbeam',(0,0,2.25),(1.85,.20,.20),wood)
  cylinder('hoist',(0,0,1.89),.24,.19,trim)
 elif kind=='sawmill':
  for sign in (-1,1):
   cylinder('sawmill_post',(sign*.83,0,.90),.14,1.8,wood,10)
  rounded('carpenter_bench',(0,0,.79),(2.3,1.15,.18),wood)
  cylinder('saw_blade',(0,-.08,1.13),.48,.055,stone,20).rotation_euler[0]=math.pi/2
  for i in range(5):
   log=cylinder('stacked_logs',(-.40+i*.21,.65,.27),.15,1.72,wood,12)
   log.rotation_euler[0]=math.pi/2
 elif kind=='pen':
  for x in (-1.5,1.5):
   for y in (-1.25,1.25):cylinder('fence_post',(x,y,.57),.13,1.14,wood)
  for y in (-1.25,1.25):rounded('rail',(0,y,.76),(3.1,.12,.14),wood)
  for x in (-1.5,1.5):rounded('side_rail',(x,0,.76),(.12,2.6,.14),wood)
 elif kind=='port':
  for x in (-1,0,1):
   rounded('pier_board',(x*.66,0,.65),(.64,3,.16),wood)
  for x in (-1.05,1.05):
   for y in (-1.2,1.2):cylinder('jetty_pile',(x,y,.45),.12,.90,wood)
 elif kind=='palisade':
  for i in range(-4,5):
   cone('sharp_post',(i*.27,0,1.10),.135,.015,2.20,wood,8)
 elif kind=='decor':
  cylinder('stone_plinth',(0,0,.22),.7,.44,stone)
  cone('totem',(0,0,1.25),.42,.09,1.75,trim)
 elif kind=='gather':
  cylinder('work_post',(0,0,.50),.31,1.0,wood)
  ellipsoid('basket',(0,-.7,.3),(.57,.45,.32),trim)
 elif kind=='guard':
  for x in (-.72,.72):
   for y in (-.72,.72):cylinder('tower_leg',(x,y,1.5),.18,3.0,wood)
  rounded('tower_floor',(0,0,2.75),(2.2,2.2,.26),wall)
  cone('watch_roof',(0,0,3.45),1.6,.02,1.34,roof,6)
 else:
  is_hall=kind=='chief'
  wide=2.2 if is_hall else 1.45
  tall=2.0 if is_hall else 1.55
  if kind=='store':wide=1.7
  if kind=='work':wide=1.9
  cylinder('foundation',(0,0,.17),wide*1.07,.35,stone,12)
  cylinder('organic_walls',(0,0,tall*.50+.20),wide,tall,wall,12)
  cone('sculpted_roof',(0,0,tall+.80),wide*1.17,.03,1.52,roof,12)
  rounded('arched_door',(0,-wide*.98,.76),(.65,.20,1.30),wood)
  ellipsoid('door_arch',(0,-wide*.98,1.39),(.35,.11,.34),wood)
  for a in (math.pi*.3,math.pi*.7,math.pi*1.3,math.pi*1.7):
   x=math.cos(a)*wide;y=math.sin(a)*wide
   cylinder('support_pillar',(x,y,tall*.52),.12,tall,trim)
  if race=='dwarf':
   for i in range(4):cylinder('stone_buttress',(math.sin(i*math.pi/2)*wide,math.cos(i*math.pi/2)*wide,.58),.25,1.15,stone,8)
  elif race=='elf':
   for s in (-1,1):
    tube('living_vine',[(s*wide*.8,0,.1),(s*wide,0,1.1),(s*.9*wide,0,2.4)],.09,green)
  elif race=='dragon':
   for s in (-1,1):cone('obsidian_spike',(s*wide*.83,0,1.8),.22,.0,1.2,roof)
  elif race=='fairy':
   ellipsoid('mushroom_cap',(0,0,tall+.63),(wide*1.22,wide*1.22,.56),roof)
  elif race=='orc':
   for s in (-1,1):cone('tusk_arch',(s*.69,-wide*.95,1.58),.14,.005,.53,trim)
  if kind=='store':
   for s in (-1,1):ellipsoid('storage_basket',(s*.7,-wide*.7,.35),(.35,.35,.35),trim)
  if kind=='work':cylinder('smoke_chimney',(.65,.35,tall+1.01),.28,1.1,stone)
 root=group('Building_'+race+'_'+kind);parent_all(root)
 return root

def environment(kind):
 reset()
 trunk=material('bark',(.37,.26,.18,1))
 needle=material('needles',(.17,.35,.22,1))
 leaf=material('leaf',(.27,.53,.27,1))
 rock=material('rock',(.47,.49,.48,1))
 grass=material('grass',(.27,.51,.22,1))
 flower=material('petal',(.75,.51,.65,1))
 if kind in ('broadleaf','conifer','sapling'):
  h=4 if kind!='sapling' else 1.6
  cylinder('curved_trunk',(0,0,h*.32),.25 if h>2 else .11,h*.64,trunk)
  if kind=='conifer':
   for i in range(4):cone('pine_branches',(0,0,h*.45+i*h*.155),1.3-i*.19,.01,1.6,needle)
  else:
   for i in range(7):
    a=i*math.tau/7
    ellipsoid('leaf_canopy',(math.cos(a)*.66,math.sin(a)*.66,h*.72+(i%2)*.29),
      (.88,.81,.72),leaf)
 elif kind=='boulder':
  o=ellipsoid('natural_boulder',(0,0,.55),(1.15,.88,.72),rock,10,7);o.rotation_euler=(.12,.2,.08)
 elif kind=='bush':
  for i in range(6):
   a=i*math.tau/6;ellipsoid('shrub',(math.cos(a)*.32,math.sin(a)*.32,.40),(.45,.38,.38),leaf)
 elif kind=='flowers':
  for i in range(9):
   a=i*2.39;r=(i%3+1)*.18
   cylinder('flower_stem',(math.cos(a)*r,math.sin(a)*r,.20),.018,.38,grass,8)
   ellipsoid('flower',(math.cos(a)*r,math.sin(a)*r,.43),(.09,.09,.07),flower)
 elif kind=='reeds':
  for i in range(12):
   a=i*2.3;r=.25+(i%4)*.13
   cone('river_reed',(math.cos(a)*r,math.sin(a)*r,.52),.07,.005,1.0,grass,7)
 else:
  for i in range(14):
   a=i*2.3;r=.10+(i%5)*.1
   cone('grass_blade',(math.cos(a)*r,math.sin(a)*r,.28),.065,.001,.55,grass,6)
 root=group('Nature_'+kind);parent_all(root)

def animal(species):
 reset();c=material('fur_'+species,{
  'rabbit':(.64,.57,.45,1),'deer':(.54,.32,.20,1),
  'boar':(.32,.25,.20,1),'wolf':(.40,.43,.45,1),
  'cow':(.73,.65,.51,1),'bull':(.43,.29,.23,1),
  'horse':(.42,.26,.17,1),'sheep':(.81,.77,.65,1),
  'goat':(.63,.59,.49,1),'chicken':(.76,.52,.33,1)}[species])
 hoof=material('hoof',(.18,.15,.13,1))
 eyes=material('animal_eyes',(.08,.08,.08,1))
 ear=material('ears',(.72,.49,.43,1))
 small=species in ('rabbit','chicken')
 scale=.58 if small else 1.
 ellipsoid('torso',(0,0,.78*scale),(.83*scale,.43*scale,.46*scale),c)
 ellipsoid('neck',(0,-.48*scale,.98*scale),(.29*scale,.31*scale,.34*scale),c)
 ellipsoid('muzzle',(0,-.69*scale,1.07*scale),(.33*scale,.31*scale,.29*scale),c)
 for sign in (-1,1):
  for y in (-.39,.36):
   ellipsoid('leg',(sign*.46*scale,y*scale,.39*scale),(.13*scale,.16*scale,.40*scale),c)
   ellipsoid('paw',(sign*.46*scale,y*scale,.105*scale),(.15*scale,.19*scale,.12*scale),hoof)
  ellipsoid('eye',(sign*.23*scale,-.92*scale,1.18*scale),(.045,.028,.045),eyes)
  ellipsoid('ear',(sign*.20*scale,-.55*scale,1.43*scale),(.13*scale,.11*scale,.27*scale),ear)
 if species in ('deer','bull','goat'):
  for sign in (-1,1):
   tube('horn',[(sign*.18*scale,-.49*scale,1.38*scale),
     (sign*.34*scale,-.47*scale,1.80*scale),(sign*.48*scale,-.41*scale,1.95*scale)],.055,hoof)
 if species=='horse':
  tube('tail',[(0,.72,.9),(0,1.02,.58),(0,1.01,.26)],.11,c)
 if species=='rabbit':
  for sign in (-1,1):ellipsoid('long_ear',(sign*.17,-.34,1.19),(.12,.10,.40),c)
 if species=='sheep':
  for i in range(12):
   a=i*math.tau/12
   ellipsoid('wool',(math.cos(a)*.56,math.sin(a)*.31,.91),(.30,.27,.25),c)
 root=group('Animal_'+species);parent_all(root)

def water_tile():
 reset()
 liquid=material('water_surface',(0.09,.36,.48,.78),metallic=.04,roughness=.19,alpha=.78)
 # Sculpted wave surface: shared tiling mesh 8x8, exported as an optional GLB.
 vertices=[];faces=[];n=24;side=8.0
 for y in range(n+1):
  for x in range(n+1):
   u=x/n*side;v=y/n*side
   z=.025*math.sin(u*2.5+v*.9)+.018*math.cos(v*3.3-u*.7)
   vertices.append((u-side/2,v-side/2,z))
 for y in range(n):
  for x in range(n):
   i=y*(n+1)+x;faces.append((i,i+1,i+n+2,i+n+1))
 mesh=bpy.data.meshes.new('Waves');mesh.from_pydata(vertices,[],faces);mesh.update()
 ob=bpy.data.objects.new('WaterTile',mesh);bpy.context.collection.objects.link(ob)
 ob.data.materials.append(liquid)
 for f in mesh.polygons:f.use_smooth=True

def main():
 ap=argparse.ArgumentParser()
 ap.add_argument('--output',default='mmo',help='Directory containing models/ and environment/')
 ap.add_argument('--only',choices=('all','characters','buildings','nature','animals','water'),default='all')
 args=ap.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
 dest=Path(args.output).resolve();stage=dest/'blender-staging'
 if args.only in ('all','characters'):
  for race in RACES:
   for variant in ('male','female','child_male','child_female'):
    villager(race,variant);export(stage/'models'/f'{race}_citizen_{variant}.glb')
 if args.only in ('all','buildings'):
  for race in RACES:
   for kind in BUILDINGS:
    building(race,kind);export(stage/'models'/f'{race}_{kind}.glb')
 if args.only in ('all','nature'):
  for kind in VEGETATION:
   environment(kind);export(stage/'environment'/f'{kind}.glb')
 if args.only in ('all','animals'):
  for species in ANIMALS:
   animal(species);export(stage/'animals'/f'{species}.glb')
 if args.only in ('all','water'):
  water_tile();export(stage/'environment'/'water_tile.glb')
 print('Asset factory complete; inspect generated models in blender-staging before publishing.')

if __name__=='__main__':main()
