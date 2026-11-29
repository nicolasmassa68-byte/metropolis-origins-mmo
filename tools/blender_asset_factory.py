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
 # Sculpted details and recognizably different silhouettes for each civilization.
 amber=material('polished_brass',(0.60,0.40,0.16,1),metallic=.52,roughness=.38)
 linen=material('linen_cloth',(.65,.53,.37,1))
 skin_light=material('skin_highlight',(0.95,.77,.59,1))
 for sign in (-1,1):
  ellipsoid('cheekbone',(sign*.235,-.275,head_y-.125),(.085,.045,.072),skin)
  ellipsoid('eye_glint',(sign*.131,-.320,head_y+.074),(.017,.015,.020),skin_light)
  ellipsoid('sleeve_cuff',(sign*(width+.14),-.015,.855),(.18,.18,.045),leather)
  ellipsoid('boot_leather_anklet',(sign*width*.47,-.07,.335),(.21,.22,.07),leather)
  ellipsoid('belt_rivet',(sign*.29,-.315,.83),(.046,.025,.048),amber)
 # Fitted sleeveless apron and structured tabard to avoid marshmallow torsos.
 ellipsoid('leather_breastplate',(0,-.305,1.10),(.24,.065,.30),leather)
 ellipsoid('woven_tunic_flap',(0,-.225,.65),(.25,.095,.35),linen)
 tube('stitched_apron_seam',[(-.21,-.293,.48),(-.22,-.31,.83),(-.20,-.337,1.06)],.017,amber)
 tube('stitched_apron_seam',[(.21,-.293,.48),(.22,-.31,.83),(.20,-.337,1.06)],.017,amber)
 if race=='dwarf':
  # Engraved helmet, layered shoulder armor, thick braided beard and compact pickaxe.
  ellipsoid('cap_front_brow',(0,-.24,head_y+.305),(.34,.16,.085),leather)
  ellipsoid('bronze_cap_emblem',(0,-.345,head_y+.32),(.075,.035,.075),amber)
  for sign in (-1,1):
   ellipsoid('reinforced_armor',(sign*(width+.065),-.055,1.32),(.26,.26,.115),leather)
   ellipsoid('armor_stud',(sign*(width+.07),-.301,1.34),(.075,.038,.075),amber)
   for i in range(4):
    ellipsoid('braided_beard_segment',(sign*.17,-.37,head_y-.25-i*.105),
      (.086,.070,.080),hair if i%2 else amber if i==3 else hair,12,9)
   tube('heavy_moustache',[(sign*.05,-.36,head_y-.095),
     (sign*.16,-.37,head_y-.115),(sign*.29,-.28,head_y-.09)],.058,hair)
  tube('pickaxe_handle',[(.20,.31,.52),(.29,.34,1.34),(.43,.39,1.94)],.045,wood if 'wood' in globals() else leather)
  tube('pickaxe_iron_head',[(.16,.39,1.97),(.43,.39,2.01),(.69,.39,1.84)],.075,trim)
 elif race=='human':
  ellipsoid('tunic_collar',(0,-.23,1.38),(.26,.10,.08),linen)
  for sign in (-1,1):
   tube('travel_satchel_strap',[(sign*.24,-.28,1.42),(-sign*.20,-.35,1.03)],.026,leather)
 elif race=='elf':
  for sign in (-1,1):
   tube('copperleaf_hair',[(sign*.19,.01,head_y+.30),
     (sign*.31,.11,head_y+.08),(sign*.40,.12,head_y-.35)],.065,hair)
   ellipsoid('forest_armor_leaf',(sign*(width+.13),-.04,1.35),(.20,.17,.12),trim)
   ellipsoid('leaf_brooch',(sign*.25,-.345,1.24),(.08,.034,.14),amber)
  tube('slim_quiver_strap',[(-.26,-.32,1.36),(.24,-.34,.83)],.025,leather)
 elif race=='orc':
  for sign in (-1,1):
   ellipsoid('heavy_bracers',(sign*(width+.17),-.025,1.03),(.20,.20,.16),leather)
   cone('bone_shoulder_tusk',(sign*(width+.18),.02,1.58),.14,.005,.35,linen,9)
  ellipsoid('war_buckle',(0,-.35,.83),(.17,.05,.15),amber)
 elif race=='dragon':
  for i in range(7):
   for sign in (-1,1):
    ellipsoid('scale_plate',(sign*(.20+i%2*.09),-.28,1.33-i*.105),
      (.095,.043,.085),trim if i%2 else leather,10,7)
  for sign in (-1,1):
   ellipsoid('horn_crest',(sign*.13,-.09,head_y+.34),(.15,.16,.18),leather)
 elif race=='fairy':
  flower=material('pollen_golden',(.88,.69,.19,1),metallic=.14,roughness=.5)
  for sign in (-1,1):
   # Layered translucent wing lobes remain visible from a top-down mobile camera.
   wing=material('wing',(0.66,.86,.92,.72),roughness=.29,alpha=.72)
   ellipsoid('upper_wing_lobe',(sign*.44,.20,1.62),(.31,.075,.36),wing)
   ellipsoid('lower_wing_lobe',(sign*.37,.20,1.24),(.23,.075,.25),wing)
   ellipsoid('wing_pollen_dot',(sign*.50,.12,1.64),(.07,.025,.07),flower)
  ellipsoid('flower_necklace',(0,-.32,1.35),(.15,.045,.10),flower)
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
  wide=1.94 if is_hall else 1.25
  tall=1.88 if is_hall else 1.40
  if kind=='store':wide=1.49;tall=1.32
  if kind=='work':wide=1.72;tall=1.59
  roof_h=1.18 if is_hall else .91
  rockdark=material('stone_masonry_'+race,(.29,.31,.29,1))
  mortar=material('stone_light_'+race,(.51,.49,.43,1))
  warm=material('warm_ochre_'+race,(.63,.40,.19,1))
  shadow=material('entry_dark_'+race,(.10,.09,.08,1))
  leaves=material('canopy_'+race,(.17,.37,.22,1))
  lightleaves=material('sunlit_leaves_'+race,(.26,.46,.27,1))
  ruby=material('ruby_crystal_'+race,(.65,.18,.16,1),metallic=.2,roughness=.26)
  light=material('light_plaster_'+race,(.65,.53,.37,1))
  cylinder('solid_rock_footing',(0,0,.18),wide*1.075,.36,rockdark,12)
  cylinder('race_specific_wall',(0,0,tall*.50+.18),wide,tall,wall,10 if race=='dwarf' else 12)
  # Entrance: dark recess, rounded timber arch and step.
  rounded('inset_doorway',(0,-wide*.98,.71),(.68,.14,1.08),shadow)
  ellipsoid('door_arch_wood',(0,-wide*.98,1.24),(.40,.15,.28),wood)
  rounded('solid_wood_door',(0,-wide*1.02,.58),(.46,.13,.89),wood)
  ellipsoid('door_handle',(.16,-wide*1.115,.57),(.045,.05,.045),trim)
  rounded('threshold',(0,-wide*1.04,.075),(1.0,.38,.15),stone)
  for angle in (.35,math.pi-.35,math.pi+.35,math.tau-.35):
   x=math.cos(angle)*wide;y=math.sin(angle)*wide
   cylinder('architectural_pier',(x,y,tall*.53),.14,tall,trim,10)
  if race=='human':
   # Hand-cut timber framing and layered thatch; inhabited medieval village.
   cone('straw_thatched_roof',(0,0,tall+.65),wide*1.25,.04,1.17,roof,18)
   for i in range(3):
    con=cone('overlapping_thatch_layer',(0,0,tall+.29+i*.28),
       wide*(1.24-i*.26),wide*(.92-i*.21),.34,roof,18)
   for angle in (0,math.pi/2,math.pi,3*math.pi/2):
    x=math.cos(angle)*wide;y=math.sin(angle)*wide
    tube('exposed_timber_frame',[(x,y,.32),(x*.95,y*.95,tall*.87)],.085,wood)
   for side in (-1,1):
    rounded('window_shutter',(side*wide*.65,-wide*.77,1.00),(.23,.12,.44),wood)
  elif race=='dwarf':
   # Squat polygonal masonry, heavy buttresses, roof of slate stone and copper trims.
   cone('slate_tier_lower',(0,0,tall+.29),wide*1.26,wide*.85,.45,rockdark,10)
   cone('slate_tier_top',(0,0,tall+.72),wide*.92,.17,.64,roof,10)
   for i in range(10):
    angle=i*math.tau/10
    x=math.cos(angle)*wide*1.01;y=math.sin(angle)*wide*1.01
    ellipsoid('rough_hewn_buttress',(x,y,.65),(.30,.29,.60),rockdark,10,8)
    ellipsoid('copper_rivet',(x*1.08,y*1.08,tall*.75),(.085,.085,.075),trim)
   cylinder('forge_chimney',(wide*.41,wide*.33,tall+.80),.24,1.3,stone,10)
   cylinder('chimney_brass_ring',(wide*.41,wide*.33,tall+1.41),.29,.11,trim,10)
   for side in (-1,1):
    tube('dwarven_door_arch',[(side*.34,-wide*1.10,.22),
      (side*.43,-wide*1.12,1.03),(0,-wide*1.12,1.54)],.08,trim)
    ellipsoid('rune_plate',(side*.51,-wide*.95,.94),(.13,.04,.20),trim)
  elif race=='elf':
   # Living tree home: wooden roots, twisting growth and a layered leaf roof.
   for i in range(7):
    angle=i*math.tau/7
    x=math.cos(angle)*wide;y=math.sin(angle)*wide
    tube('twisted_living_root',[(x*1.25,y*1.25,.06),(x*1.06,y*1.06,.59),
      (x*.94,y*.94,tall+1.02)],.13,wood)
   ellipsoid('leaf_roof_lower',(0,0,tall+.43),(wide*1.18,wide*1.09,.46),leaves)
   ellipsoid('leaf_roof_crown',(0,0,tall+.85),(wide*.88,wide*.87,.51),lightleaves)
   for i in range(11):
    a=i*2.39
    ellipsoid('leafy_canopy_detail',(math.cos(a)*wide*.81,math.sin(a)*wide*.82,
        tall+.35+(i%3)*.25),(.39,.40,.28),leaves if i%2 else lightleaves,12,8)
   for side in (-1,1):
    tube('vine_arch',[(side*.55,-wide*1.04,.17),(side*.64,-wide*1.10,.93),
      (side*.15,-wide*1.10,1.53)],.065,leaves)
  elif race=='dragon':
   # Obsidian and magma-inspired bastion with spiked roof and runic gems.
   cone('volcanic_roof_lower',(0,0,tall+.32),wide*1.18,wide*.91,.42,roof,8)
   cone('volcanic_spire',(0,0,tall+.93),wide*.81,.08,1.1,rockdark,8)
   for i in range(8):
    a=i*math.tau/8
    x=math.cos(a)*wide;y=math.sin(a)*wide
    cone('basalt_fin',(x,y,tall+.26),.18,.005,.77,rockdark,6)
    ellipsoid('crystal_glyph',(x*1.045,y*1.045,.92),(.12,.10,.27),ruby,9,7)
   for side in (-1,1):
    cone('dragon_gate_horn',(side*.67,-wide*1.02,1.35),.20,.005,.78,trim,9)
   cone('spire_tip',(0,0,tall+1.65),.15,.007,.55,ruby,8)
  elif race=='orc':
   # Rough hide-and-timber longhouse, defensive stakes and bone trophies.
   cone('hide_roof_lower',(0,0,tall+.33),wide*1.21,wide*.92,.51,roof,7)
   cone('hide_roof_top',(0,0,tall+.79),wide*.92,.07,.87,wood,7)
   for i in range(8):
    a=i*math.tau/8
    x=math.cos(a)*wide*1.03;y=math.sin(a)*wide*1.03
    tube('lashed_log_pole',[(x,y,.16),(x,y,tall+.28)],.125,wood)
    cone('defense_spike',(x,y,tall+.52),.14,.005,.50,wood,7)
   for side in (-1,1):
    horn=cone('tusk_gates',(side*.49,-wide*1.10,1.33),.16,.005,.65,mortar,10)
    horn.rotation_euler[1]=side*.32
  elif race=='fairy':
   # Colorful mushroom roof, curved stalks, pollen lanterns and spotted cap.
   cylinder('mushroom_stalk',(0,0,tall*.60),wide*.86,tall*.95,light,14)
   ellipsoid('rounded_mushroom_cap',(0,0,tall+.47),
      (wide*1.32,wide*1.30,.64),roof,20,12)
   ellipsoid('mushroom_crown',(0,0,tall+.84),
      (wide*.72,wide*.71,.39),roof)
   for i in range(16):
    a=i*2.4;r=wide*(.48+(i%4)*.17)
    ellipsoid('mushroom_cap_spot',(math.cos(a)*r,math.sin(a)*r,
      tall+.86-(i%3)*.12),(.15,.16,.038),mortar,10,7)
   for side in (-1,1):
    tube('flowering_stem',[(side*wide*.84,0,.15),
      (side*wide*1.12,0,.88),(side*wide*.97,0,1.47)],.06,leaves)
    ellipsoid('glow_flower',(side*wide*.97,0,1.48),(.20,.20,.18),warm)
  if kind=='store':
   for i in range(4):
    x=(i-1.5)*.49
    ellipsoid('storage_pottery',(x,-wide*.86,.31),(.20,.24,.31),warm,12,9)
    ellipsoid('storage_lid',(x,-wide*.86,.58),(.15,.16,.065),wood)
  if kind=='work':
   cylinder('craft_chimney',(wide*.45,wide*.48,tall+.93),.24,1.23,rockdark,10)
   rounded('smith_worktable',(-wide*.69,-wide*.71,.38),(.66,.48,.42),wood)
   for i in range(4):
    ellipsoid('hanging_tool',(i*.14-.19,-wide*.78,1.21),
      (.045,.045,.18),trim)
  if is_hall:
   for side in (-1,1):
    cylinder('tribal_standard',(side*wide*.75,-wide*.70,1.56),.067,2.4,wood)
    ellipsoid('ceremonial_banner',(side*wide*.75,-wide*.70,2.67),
      (.17,.075,.29),trim)

 root=group('Building_'+race+'_'+kind);parent_all(root)
 return root

def environment(kind):
 reset()
 bark=material('deep_bark',(.25,.17,.115,1))
 bark2=material('bark_highlight',(.40,.27,.15,1))
 leaf_palette=[
  material('leaves_moss',(.13,.35,.18,1)),
  material('leaves_deep',(.10,.29,.15,1)),
  material('leaves_mid',(.20,.42,.22,1)),
  material('leaves_sunlit',(.30,.48,.23,1))]
 needle_palette=[
  material('conifer_dark',(.075,.23,.17,1)),
  material('conifer_mid',(.10,.31,.20,1)),
  material('conifer_light',(.15,.39,.24,1))]
 stone=material('stone',(.36,.39,.37,1))
 grass=material('grass',(.21,.46,.20,1))
 petal=material('petal',(.75,.47,.61,1))
 if kind in ('broadleaf','sapling'):
  small=kind=='sapling'
  h=1.5 if small else 4.4
  tube('tapered_trunk',[(0,0,.04),(.01,.03,h*.20),(-.08,.04,h*.47),(.04,.04,h*.72)],.105 if small else .21,bark)
  for idx in range(5 if small else 9):
   phi=idx*2.399
   high=h*(.49+idx%3*.065)
   length=(.32 if small else .84)*(0.85+idx%4*.11)
   ex=math.cos(phi)*length;ey=math.sin(phi)*length
   tube('living_branch',[(0,0,high*.77),(ex*.44,ey*.42,high),(ex,ey,high+.11)],.035 if small else .078,bark2)
   for j in range(2 if small else 3):
    off=j*.27;ux=ex+(j-1)*.19;uy=ey+math.cos(idx*3+j)*.21
    ellipsoid('asymmetric_leaf_mass',(ux,uy,high+.12+off),
     ((.31 if small else .52)*(1+j*.09),(.30 if small else .52),(.25 if small else .44)),
     leaf_palette[(idx+j)%4],12,9)
  ellipsoid('central_crown',(.03,0,h*.81),
   (.39,.37,.45) if small else (.78,.74,.85),leaf_palette[2],14,10)
 elif kind=='conifer':
  tube('pine_trunk',[(0,0,.05),(.04,0,1.4),(-.02,.04,3.8)],.155,bark)
  for i in range(7):
   z=.83+i*.44
   r=1.20-i*.125
   cone('layered_pine_branches',(0,0,z),r,.022,.85,needle_palette[i%3],10)
   for j in range(3):
    a=(j/3)*math.tau+i*.46
    tube('exposed_pine_branch',[(0,0,z-.28),(math.cos(a)*r*.75,math.sin(a)*r*.75,z-.34)],.045,bark2)
 elif kind=='boulder':
  for i in range(4):
   a=i*2.399
   o=ellipsoid('irregular_boulder',(math.cos(a)*.24,math.sin(a)*.20,.43+(i%2)*.10),
    (.63+(i%3)*.10,.54,.49),stone,10,7)
   o.rotation_euler=(.11*i,.21*i,.18*i)
 elif kind=='bush':
  for i in range(11):
   a=i*2.399;r=.24+(i%4)*.11
   ellipsoid('wild_shrub',(math.cos(a)*r,math.sin(a)*r,.38+(i%3)*.13),
      (.33,.29,.32),leaf_palette[i%4],12,9)
 elif kind=='flowers':
  for i in range(13):
   a=i*2.39;r=(i%5+1)*.13
   cylinder('flower_stem',(math.cos(a)*r,math.sin(a)*r,.19),.013,.38,grass,7)
   ellipsoid('flower',(math.cos(a)*r,math.sin(a)*r,.42),(.067,.070,.045),petal)
 elif kind=='reeds':
  for i in range(15):
   a=i*2.3;r=.25+(i%4)*.13
   cone('river_reed',(math.cos(a)*r,math.sin(a)*r,.52),.048,.002,.9+(i%3)*.19,grass,7)
 else:
  for i in range(20):
   a=i*2.3;r=.10+(i%6)*.1
   cone('tuft_of_grass',(math.cos(a)*r,math.sin(a)*r,.28),.035,.001,.52,grass,6)
 root=group('Nature_'+kind);parent_all(root)

def animal(species):
 reset()
 palette={
  'rabbit':(.62,.54,.42,1),'deer':(.49,.29,.17,1),
  'boar':(.29,.23,.20,1),'wolf':(.40,.43,.45,1),
  'cow':(.73,.65,.49,1),'bull':(.43,.29,.23,1),
  'horse':(.39,.21,.115,1),'sheep':(.84,.79,.69,1),
  'goat':(.59,.53,.42,1),'chicken':(.76,.49,.28,1)}
 coat=material('coat_'+species,palette[species])
 shadow=material('coat_shadow_'+species,tuple(v*.72 for v in palette[species][:3])+(1,))
 hair=material('mane_'+species,(.17,.105,.07,1))
 hooves=material('hooves_'+species,(.15,.12,.10,1))
 ivory=material('horn_ivory',(.9,.84,.69,1))
 eyes=material('animal_pupils',(.07,.08,.08,1),roughness=.30)
 blush=material('inner_ears',(.77,.49,.43,1))
 if species=='horse':
  # Long-legged, sloped-neck horse instead of a rabbit-like ball.
  ellipsoid('deep_chest',(0,-.34,1.33),(.43,.48,.54),coat,20,14)
  ellipsoid('horse_flanks',(0,.30,1.28),(.44,.77,.46),coat,20,14)
  ellipsoid('hip_muscles',(0,.78,1.25),(.40,.34,.41),coat)
  tube('powerful_neck',[(0,-.55,1.31),(0,-.78,1.72),(0,-.94,1.99)],.235,coat)
  ellipsoid('long_horse_face',(0,-1.02,1.95),(.23,.30,.34),coat)
  ellipsoid('velvet_muzzle',(0,-1.26,1.78),(.21,.25,.16),shadow)
  for sign in (-1,1):
   x=sign*.29
   tube('foreleg_upper',[(x,-.58,1.22),(x,-.60,.84),(x,-.58,.46)],.125,coat)
   tube('hindleg_upper',[(x,.74,1.20),(x,.77,.80),(x,.62,.48)],.145,coat)
   tube('pastern',[(x,-.58,.46),(x,-.59,.18)],.095,shadow)
   tube('rear_pastern',[(x,.62,.48),(x,.68,.18)],.095,shadow)
   ellipsoid('front_hoof',(x,-.62,.13),(.15,.22,.11),hooves)
   ellipsoid('rear_hoof',(x,.69,.13),(.16,.23,.12),hooves)
   ellipsoid('ear',(sign*.15,-.94,2.25),(.095,.12,.22),coat)
   ellipsoid('horse_eye',(sign*.212,-1.03,2.005),(.045,.03,.046),eyes)
  for j in range(10):
   tube('swept_mane',[(0,-.69+j*.032,2.13-j*.063),
       (0,-.53+j*.042,2.20-j*.065),(0,-.39+j*.048,2.12-j*.068)],.042,hair)
  tube('flowing_tail',[(0,.89,1.54),(0,1.18,1.30),(0,1.38,.88),(0,1.39,.52)],.10,hair)
 elif species=='chicken':
  ellipsoid('feathered_body',(0,0,.49),(.35,.47,.36),coat)
  ellipsoid('small_head',(0,-.34,.83),(.21,.22,.22),coat)
  cone('beak',(0,-.58,.78),.11,.005,.23,ivory).rotation_euler[0]=math.pi/2
  for sign in (-1,1):
   ellipsoid('wing',(sign*.30,.03,.49),(.17,.30,.20),shadow)
   cylinder('leg',(sign*.15,-.05,.14),.045,.24,ivory,8)
   ellipsoid('eye',(sign*.19,-.45,.88),(.035,.025,.04),eyes)
  for i in range(4):ellipsoid('tail_feather',(0,.38+i*.055,.72+i*.075),(.07,.15,.25),shadow)
  for i in range(3):ellipsoid('comb',(0,-.40+i*.095,1.065),(.085,.075,.11),material('red_comb',(.75,.18,.13,1)))
 elif species=='rabbit':
  ellipsoid('rabbit_body',(0,.10,.41),(.31,.53,.32),coat)
  ellipsoid('rabbit_head',(0,-.34,.54),(.29,.31,.28),coat)
  ellipsoid('round_tail',(0,.60,.50),(.15,.17,.17),ivory)
  for sign in (-1,1):
   ear=ellipsoid('long_rabbit_ear',(sign*.15,-.34,1.02),(.12,.10,.43),coat)
   ear.rotation_euler[1]=sign*.11
   ellipsoid('pink_ear_inset',(sign*.15,-.44,1.04),(.065,.025,.29),blush)
   ellipsoid('rabbit_eye',(sign*.22,-.54,.62),(.048,.025,.05),eyes)
   ellipsoid('hind_paw',(sign*.26,.36,.15),(.18,.24,.13),coat)
   ellipsoid('front_paw',(sign*.18,-.34,.12),(.12,.16,.11),coat)
  ellipsoid('pink_nose',(0,-.63,.47),(.065,.045,.045),blush)
 else:
  is_wool=species=='sheep'
  is_bovine=species in ('cow','bull')
  body_r=.60 if is_bovine else .49
  ellipsoid('torso',(0,.12,.90),(.46,.79,body_r),coat,20,14)
  ellipsoid('shoulders',(0,-.49,1.02),(.38,.33,.41),coat)
  ellipsoid('neck',(0,-.64,1.13),(.29,.35,.37),coat)
  ellipsoid('head',(0,-.88,1.30),(.29,.33,.27),coat)
  ellipsoid('muzzle',(0,-1.11,1.22),(.26,.26,.17),shadow)
  for sign in (-1,1):
   x=sign*.31
   for y in (-.49,.62):
    tube('articulated_leg',[(x,y,1.00),(x,y,.57),(x,y,.24)],.12 if is_bovine else .09,coat)
    ellipsoid('hoof',(x,y-.025,.115),(.17,.21,.115),hooves)
   ellipsoid('ear',(sign*.30,-.76,1.49),(.18,.10,.12),coat)
   ellipsoid('eye',(sign*.23,-1.04,1.40),(.046,.025,.049),eyes)
   if species in ('deer','bull','goat'):
    tube('curving_horn',[(sign*.18,-.73,1.51),
       (sign*.33,-.74,1.82),(sign*.44,-.64,2.00)],.068,ivory)
  if species=='boar':
   for sign in (-1,1):cone('boar_tusk',(sign*.16,-1.22,1.21),.09,.002,.22,ivory)
  if species=='wolf':
   for sign in (-1,1):cone('wolf_ear',(sign*.22,-.72,1.59),.15,.001,.32,coat)
   tube('bushy_tail',[(0,.78,1.13),(0,1.10,1.19),(0,1.32,.93)],.14,shadow)
  if species=='sheep':
   for i in range(17):
    a=i*2.39
    y=-.52+(i%5)*.27
    ellipsoid('wool_lock',(math.cos(a)*.35,y,1.03+math.sin(a)*.31),(.28,.28,.28),ivory)
  if species in ('cow','bull'):
   ellipsoid('wide_chest',(0,-.30,.91),(.44,.42,.49),coat)
   if species=='cow':ellipsoid('udder',(0,.36,.52),(.25,.26,.18),blush)
  if species=='deer':
   tube('slender_tail',[(0,.80,1.10),(0,.99,1.02)],.075,ivory)
  if species=='goat':
   tube('goatee',[(0,-1.08,1.04),(0,-1.11,.83)],.08,shadow)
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
