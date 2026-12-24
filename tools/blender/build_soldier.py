"""Turns a rigged generated character into a light skinned GLB for the game:
public/models/soldiers/<name>.glb and <name>-low.glb (phones).

  python tools/blender/build_soldier.py rigged.glb public/models/soldiers/gang.glb

Needs Python 3.13 with `pip install bpy`. The input is the output of the rigging service: an armature
with bones Hips, Spine*, Head, Left/Right Arm, ForeArm, Hand, UpLeg, Leg, Foot, and one mesh in an
A-pose facing the front. (The image-to-3D model faces sideways; turn it to the front before rigging,
or the rig comes out wrong.)
Output: the character faces -z like every player in the game, stands on y = 0, and is scaled so its
hip joints are 0.9 m up, the height of the built-in figure's hips (public/gait.js). The game moves
the bones itself (public/soldier-skin.js); no animation is kept.
"""
import argparse, math, sys
import bpy
import numpy as np
from mathutils import Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--tris', type=int, default=9000)
ap.add_argument('--tex', type=int, default=1024, help='colour texture; relief and roughness get half of it')
ap.add_argument('--rough', type=float, default=0.35, help='lifts the roughness: generated finishes are too glossy')
ap.add_argument('--low', type=float, default=0.4, help='share of the triangles kept in <name>-low.glb')
ap.add_argument('--hips', type=float, default=0.9)
a = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a.src)
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
body = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and o.parent is arm)
for o in list(bpy.context.scene.objects):
    if o not in (arm, body): bpy.data.objects.remove(o)
for act in list(bpy.data.actions): bpy.data.actions.remove(act)
arm.animation_data_clear()

# face -z in the game (+y here), hip joints at the built-in figure's height, feet on the ground
hip = (arm.matrix_world @ arm.data.bones['LeftUpLeg'].head_local).z
co = np.array([(body.matrix_world @ v.co)[:] for v in body.data.vertices])
k = a.hips / (hip - co[:, 2].min())
arm.matrix_world = Matrix.Scale(k, 4) @ Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Translation((0, 0, -co[:, 2].min())) @ arm.matrix_world
bpy.context.view_layer.update()
for o in (arm, body): o.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def simplify(target):
    bpy.context.view_layer.objects.active = body
    n = sum(len(p.vertices) - 2 for p in body.data.polygons)
    if n > target:
        m = body.modifiers.new('d', 'DECIMATE'); m.ratio = target / n
        # the armature modifier must stay last
        while body.modifiers[0].name != 'd': bpy.ops.object.modifier_move_up(modifier='d')
        bpy.ops.object.modifier_apply(modifier='d')

bpy.context.view_layer.objects.active = body
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.mesh.remove_doubles(threshold=1e-5) # welded seams do not tear when the mesh is simplified
bpy.ops.object.mode_set(mode='OBJECT')
for im in bpy.data.images:
    size = a.tex if im.name.startswith('Color') else a.tex // 2
    if im.size[0] > size: im.scale(size, size)
    if im.name.startswith('ORM') and a.rough:
        px = np.empty(im.size[0] * im.size[1] * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(-1, 4)
        px[:, 1] = a.rough + px[:, 1] * (1 - a.rough); px[:, 2] = 0 # cloth and skin: nothing here is metal
        im.pixels.foreach_set(px.ravel()); im.update()
simplify(a.tris)
for p in body.data.polygons: p.use_smooth = True
body.name = body.data.name = 'soldier'

def export(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_image_format='JPEG', export_image_quality=85,
                              export_animations=False, export_skins=True, export_def_bones=False)
    print(path, sum(len(p.vertices) - 2 for p in body.data.polygons), 'tris')
export(a.out)
if a.low:
    simplify(int(a.tris * a.low))
    for mat in body.data.materials:
        bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        for name in ('Normal', 'Roughness', 'Metallic'):
            for l in list(bsdf.inputs[name].links): mat.node_tree.links.remove(l)
        bsdf.inputs['Roughness'].default_value = 0.8; bsdf.inputs['Metallic'].default_value = 0
    for im in bpy.data.images:
        if im.name.startswith('Color'): im.scale(a.tex // 2, a.tex // 2)
    export(a.out.replace('.glb', '-low.glb'))
hd = arm.data.bones['Head'].head_local
print('hip joint', [round(v, 3) for v in arm.data.bones['LeftUpLeg'].head_local], 'head', [round(v, 3) for v in hd], 'top', round(max(v.co.z for v in body.data.vertices), 3))
