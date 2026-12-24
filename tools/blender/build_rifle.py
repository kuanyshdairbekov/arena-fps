"""Turns the raw generated rifle (one mesh, 4K textures) into the game's rifle.glb.

  python tools/blender/build_rifle.py raw.glb public/models/rifle.glb --tex 2048
  python tools/blender/build_rifle.py raw.glb public/models/rifle-low.glb --tex 1024 --tris 16000

Needs Python 3.13 with `pip install bpy` (or run it with `blender --background --python ... --`).
Output meshes, all in gun space (metres, muzzle towards -z, y up, bore at y = 0.002):
  body - everything but the magazine;  mag - the magazine;  far - light whole gun for other players
"""
import argparse, math, sys
import bpy, bmesh
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--tex', type=int, default=2048)
ap.add_argument('--tris', type=int, default=0, help='triangles for body + mag, 0 keeps the source')
ap.add_argument('--far', type=int, default=5000)
ap.add_argument('--length', type=float, default=0.997)
ap.add_argument('--muzzle', type=float, default=-0.62, help='z of the muzzle tip')
ap.add_argument('--top', type=float, default=0.066, help='y of the highest point (front sight)')
ap.add_argument('--cut-y', type=float, default=-0.038, help='the magazine starts below this')
ap.add_argument('--cut-z', type=float, default=-0.058, help='and in front of this')
a = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a.src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not meshes: raise SystemExit('no mesh in ' + a.src)
for o in bpy.context.scene.objects: o.select_set(o in meshes)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
gun = bpy.context.view_layer.objects.active
gun.data.transform(gun.matrix_world); gun.parent = None; gun.matrix_world = Matrix.Identity(4)

# Blender is z-up: game (x, y, z) = Blender (x, z, -y). The source muzzle points to game +z: turn it round.
gun.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
def bounds(me):
    c = [v.co for v in me.vertices]
    return Vector(map(min, *c)), Vector(map(max, *c))
lo, hi = bounds(gun.data)
k = a.length / (hi.y - lo.y)
gun.data.transform(Matrix.Scale(k, 4)); lo, hi = bounds(gun.data)
gun.data.transform(Matrix.Translation((-(lo.x + hi.x) / 2, -a.muzzle - hi.y, a.top - hi.z)))

def triangles(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
def decimate(o, target):
    n = triangles(o)
    if target and n > target:
        m = o.modifiers.new('d', 'DECIMATE'); m.ratio = target / n
        bpy.context.view_layer.objects.active = o
        for x in bpy.context.scene.objects: x.select_set(x == o)
        bpy.ops.object.modifier_apply(modifier='d')
def copy(o, name):
    c = o.copy(); c.data = o.data.copy(); c.name = c.data.name = name
    bpy.context.collection.objects.link(c); return c

far = copy(gun, 'far'); decimate(far, a.far)
decimate(gun, a.tris)

# split off the magazine: cut along the two planes, keep one side in each copy, close the openings
def split(o, keep_mag):
    bm = bmesh.new(); bm.from_mesh(o.data)
    geom = lambda: bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom(), plane_co=(0, 0, a.cut_y), plane_no=(0, 0, 1))
    low = [f for f in bm.faces if f.calc_center_median().z < a.cut_y]
    sel = set(low) | {e for f in low for e in f.edges} | {v for f in low for v in f.verts}
    bmesh.ops.bisect_plane(bm, geom=list(sel), plane_co=(0, -a.cut_z, 0), plane_no=(0, 1, 0))
    in_mag = lambda f: (c := f.calc_center_median()).z < a.cut_y and c.y > -a.cut_z
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if in_mag(f) != keep_mag], context='FACES')
    edge = [e for e in bm.edges if e.is_boundary and all(abs(v.co.z - a.cut_y) < 1e-4 and v.co.y > -a.cut_z - 1e-4 for v in e.verts)]
    if edge: bmesh.ops.holes_fill(bm, edges=edge, sides=0)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(o.data); bm.free()
mag = copy(gun, 'mag'); split(mag, True)
gun.name = gun.data.name = 'body'; split(gun, False)

for im in bpy.data.images:
    if im.size[0] > a.tex: im.scale(a.tex, a.tex)
for o in list(bpy.context.scene.objects):
    if o not in (gun, mag, far): bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=a.out, export_format='GLB', export_apply=True, export_yup=True,
                          export_image_format='JPEG', export_image_quality=88, export_animations=False)
for o in (gun, mag, far):
    lo, hi = bounds(o.data)
    print(f'{o.name}: {triangles(o)} tris, x {lo.x:.3f}..{hi.x:.3f}, y {lo.z:.3f}..{hi.z:.3f}, z {-hi.y:.3f}..{-lo.y:.3f}')
