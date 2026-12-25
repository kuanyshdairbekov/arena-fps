"""Turns the raw generated fist (a left hand, grey clay) into the game's hands.glb.

  python tools/blender/build_hand.py raw.glb public/models/hands.glb
  python tools/blender/build_hand.py raw.glb public/models/hands-low.glb --tris 3500 --tex 512

Needs Python 3.13 with `pip install bpy` (or run it with `blender --background --python ... --`).
Output meshes `handL` and `handR` in the space of arm() in models.js: metres, the gripped handle
stands along y through the origin, fingers wrap round its front (-z), the wrist ends towards +z.
Only the shape and the relief are used; the game colours the hand to the character's skin or glove.
"""
import argparse, math, sys
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--tex', type=int, default=1024)
ap.add_argument('--tris', type=int, default=12000, help='triangles per hand')
ap.add_argument('--height', type=float, default=0.104, help='thumb knuckle to the edge of the little finger')
ap.add_argument('--thin', type=float, default=0.84, help='the generated fist is too thick from palm to knuckles')
ap.add_argument('--at', type=float, nargs=3, default=(0.01, 0.006, 0.023), help='moves the right fist (x, y, z) so that the handle runs through the origin')
a = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a.src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not meshes: raise SystemExit('no mesh in ' + a.src)
for o in bpy.context.scene.objects: o.select_set(o in meshes)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
hand = bpy.context.view_layer.objects.active
hand.data.transform(hand.matrix_world); hand.parent = None; hand.matrix_world = Matrix.Identity(4)

def bounds(me):
    c = [v.co for v in me.vertices]
    return Vector(map(min, *c)), Vector(map(max, *c))
# Blender is z-up: game (x, y, z) = Blender (x, z, -y). The source has its fingers towards game +z
# and its palm towards -x: half a turn makes it a left hand in arm space (palm towards +x).
hand.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
lo, hi = bounds(hand.data)
k = a.height / (hi.z - lo.z)
hand.data.transform(Matrix.Diagonal((k * a.thin, k, k, 1))); lo, hi = bounds(hand.data)
hand.data.transform(Matrix.Translation((-(lo.x + hi.x) / 2 - a.at[0], -(lo.y + hi.y) / 2 - a.at[2], -(lo.z + hi.z) / 2 + a.at[1])))

m = hand.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, a.tris / sum(len(p.vertices) - 2 for p in hand.data.polygons))
bpy.ops.object.modifier_apply(modifier='d')
for p in hand.data.polygons: p.use_smooth = True
hand.name = hand.data.name = 'handL'
right = hand.copy(); right.data = hand.data.copy(); right.name = right.data.name = 'handR'
bpy.context.collection.objects.link(right)
right.data.transform(Matrix.Diagonal((-1, 1, 1, 1))); right.data.flip_normals()

for im in bpy.data.images:
    if im.size[0] > a.tex: im.scale(a.tex, a.tex)
for o in list(bpy.context.scene.objects):
    if o not in (hand, right): bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=a.out, export_format='GLB', export_apply=True, export_yup=True,
                          export_image_format='JPEG', export_image_quality=85, export_animations=False)
for o in (hand, right):
    lo, hi = bounds(o.data)
    print(f'{o.name}: {len(o.data.polygons)} tris, x {lo.x:.3f}..{hi.x:.3f}, y {lo.z:.3f}..{hi.z:.3f}, z {-hi.y:.3f}..{-lo.y:.3f}')
