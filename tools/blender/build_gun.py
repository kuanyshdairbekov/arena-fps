"""Turns a raw generated gun (one mesh, 4K textures) into the game's <gun>.glb.

  python tools/blender/build_gun.py raw.glb public/models/pistol.glb --gun pistol
  python tools/blender/build_gun.py raw.glb public/models/pistol-low.glb --gun pistol --tex 1024 --tris 9000

Needs Python 3.13 with `pip install bpy` (or run it with `blender --background --python ... --`).
Output meshes, all in gun space (metres, muzzle towards -z, y up):
  body - everything that does not move;  one mesh per moving part (mag, bolt, pump);
  far - light whole gun for other players
The rifle has its own script, build_rifle.py.
"""
import argparse, math, sys
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector

# length: muzzle to butt.  slim: width factor, generated guns come out too thick.
# muzzle: z of the muzzle tip.  top: y of the highest point.
# parts: name -> (planes, test). Planes are (point, normal) cuts in gun space made before the split,
# test(x, y, z) says whether a face centre belongs to the part.
GUNS = {
    'pistol': dict(
        length=0.272, slim=0.86, muzzle=-0.172, top=0.068, tris=22000, far=2500,
        parts={
            # the slide: everything above the frame rails
            'bolt': ([((0, 0.0215, 0), (0, 1, 0))], lambda x, y, z: y > 0.0215),
            # the magazine floor plate under the grip
            'mag': ([((0, -0.0845, 0), (0, 1, 0))], lambda x, y, z: y < -0.0845),
        }),
    'shotgun': dict(
        length=1.0, slim=0.85, muzzle=-0.615, top=0.062, tris=40000, far=4500,
        parts={
            'pump': ([((0, 0, -0.222), (0, 0, 1)), ((0, 0, -0.43), (0, 0, 1)), ((0, 0.008, 0), (0, 1, 0))],
                     lambda x, y, z: -0.43 < z < -0.222 and y < 0.008),
        }),
    'sniper': dict(
        length=1.3, slim=0.85, muzzle=-0.86, top=0.125, tris=50000, far=5500,
        parts={
            'mag': ([((0, -0.115, 0), (0, 1, 0)), ((0, 0, -0.137), (0, 0, 1)), ((0, 0, 0.016), (0, 0, 1))],
                    lambda x, y, z: y < -0.115 and -0.137 < z < 0.016),
        }),
}

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--gun', required=True, choices=list(GUNS))
ap.add_argument('--tex', type=int, default=2048)
ap.add_argument('--tris', type=int, default=0, help='triangles for body and parts together, 0 keeps the default')
ap.add_argument('--far', type=int, default=0)
ap.add_argument('--rough', type=float, default=0.35, help='lifts the roughness: 0 keeps the source')
ap.add_argument('--no-turn', action='store_true', help='the source muzzle already points the right way')
a = ap.parse_args(argv)
G = GUNS[a.gun]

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
if not a.no_turn: gun.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
def bounds(me):
    c = [v.co for v in me.vertices]
    return Vector(map(min, *c)), Vector(map(max, *c))
lo, hi = bounds(gun.data)
k = G['length'] / (hi.y - lo.y)
gun.data.transform(Matrix.Diagonal((k * G['slim'], k, k, 1))); lo, hi = bounds(gun.data)
gun.data.transform(Matrix.Translation((-(lo.x + hi.x) / 2, -G['muzzle'] - hi.y, G['top'] - hi.z)))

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

far = copy(gun, 'far'); decimate(far, a.far or G['far'])

# gun space -> Blender
B = lambda p: Vector((p[0], -p[2], p[1]))
planes = [(B(co), B(no)) for cuts, _ in G['parts'].values() for co, no in cuts]
def owner(f):
    c = f.calc_center_median()
    for name, (_, test) in G['parts'].items():
        if test(c.x, c.z, -c.y): return name
    return 'body'
# cut along every plane, keep one owner's faces in each copy, close the openings the cuts left
def split(o, keep):
    bm = bmesh.new(); bm.from_mesh(o.data)
    for co, no in planes:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if owner(f) != keep], context='FACES')
    on = lambda v: any(abs((v.co - co).dot(no)) < 1e-4 for co, no in planes)
    edge = [e for e in bm.edges if e.is_boundary and all(on(v) for v in e.verts)]
    if edge: bmesh.ops.holes_fill(bm, edges=edge, sides=0)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(o.data); bm.free()
parts = []
for name in G['parts']:
    p = copy(gun, name); split(p, name); parts.append(p)
gun.name = gun.data.name = 'body'; split(gun, 'body')
out = [gun] + parts
full = sum(triangles(o) for o in out); want = a.tris or G['tris']
for o in out: decimate(o, max(300, want * triangles(o) // full)) # after the cut, so the openings stay straight

for im in bpy.data.images:
    if im.size[0] > a.tex: im.scale(a.tex, a.tex)
    if im.name.startswith('ORM'): # generated finishes are too glossy: in the sun the gun turns white
        px = np.empty(im.size[0] * im.size[1] * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(-1, 4)
        print(f'roughness {px[:, 1].mean():.2f}, metal {px[:, 2].mean():.2f}')
        px[:, 1] = a.rough + px[:, 1] * (1 - a.rough)
        im.pixels.foreach_set(px.ravel()); im.update()
for o in list(bpy.context.scene.objects):
    if o not in out and o is not far: bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=a.out, export_format='GLB', export_apply=True, export_yup=True,
                          export_image_format='JPEG', export_image_quality=88, export_animations=False)
for o in out + [far]:
    lo, hi = bounds(o.data)
    print(f'{o.name}: {triangles(o)} tris, x {lo.x:.3f}..{hi.x:.3f}, y {lo.z:.3f}..{hi.z:.3f}, z {-hi.y:.3f}..{-lo.y:.3f}')
