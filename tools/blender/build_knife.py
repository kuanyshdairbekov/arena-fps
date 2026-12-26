"""Turns a raw generated knife (one mesh, big textures) into a knife finish of the game:
public/models/skins/knife-<id>.glb and its -low copy for phones.

  python tools/blender/build_knife.py raw.glb public/models/skins/knife-pyshaq.glb --length 0.3 --handle 0.62 1

Needs Python 3.13 with `pip install bpy` (or run it with `blender --background --python ... --`).
Output meshes in the space of the built-in knife (metres, blade towards -z, cutting edge down,
the middle of the grip in the fist at z = 0.06):  body - for the player's own hand;
far - a light copy for other players.
"""
import argparse, math, sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--length', type=float, required=True, help='tip to pommel, metres')
ap.add_argument('--handle', type=float, nargs=2, required=True, help='where the fist holds it: from..to along the length, 0 = tip, 1 = pommel')
ap.add_argument('--turn', type=float, default=0, help='degrees about the vertical: generated knives point their blade either way')
ap.add_argument('--roll', type=float, default=0, help='degrees about the blade, to bring the cutting edge down')
ap.add_argument('--slim', type=float, default=1, help='width factor')
ap.add_argument('--drop', type=float, default=0, help='moves the knife down in the fist, metres')
ap.add_argument('--tris', type=int, default=9000)
ap.add_argument('--far', type=int, default=900)
ap.add_argument('--tex', type=int, default=1024, help='colour texture; relief and roughness get the same')
ap.add_argument('--rough', type=float, default=0.25, help='lifts the roughness: generated finishes are too glossy')
a = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a.src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not meshes: raise SystemExit('no mesh in ' + a.src)
for o in bpy.context.scene.objects: o.select_set(o in meshes)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
knife = bpy.context.view_layer.objects.active
knife.data.transform(knife.matrix_world); knife.parent = None; knife.matrix_world = Matrix.Identity(4)

def bounds(vs):
    c = [v.co for v in vs]
    return Vector(map(min, *c)), Vector(map(max, *c))
# Blender is z-up: game (x, y, z) = Blender (x, z, -y), so the tip must end up at the largest Blender y
knife.data.transform(Matrix.Rotation(math.radians(a.roll), 4, 'Y') @ Matrix.Rotation(math.radians(a.turn), 4, 'Z'))
lo, hi = bounds(knife.data.vertices)
k = a.length / (hi.y - lo.y)
knife.data.transform(Matrix.Diagonal((k * a.slim, k, k, 1)))
lo, hi = bounds(knife.data.vertices)
y0, y1 = hi.y - a.handle[1] * a.length, hi.y - a.handle[0] * a.length
glo, ghi = bounds([v for v in knife.data.vertices if y0 <= v.co.y <= y1])
knife.data.transform(Matrix.Translation((-(glo.x + ghi.x) / 2, -0.06 - (y0 + y1) / 2, -0.005 - a.drop - (glo.z + ghi.z) / 2)))

# Simplifying the mesh moves the edges of its texture islands a little, onto texels nothing was
# painted on, which shows as pale cracks. So first spread every island's colours outwards.
def spread(im, mesh):
    w, h = im.size
    uv = np.empty(len(mesh.loops) * 2, 'f'); mesh.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2) * (w, h)
    used = np.zeros((h, w), bool)
    for p in mesh.polygons: # mark the texels each triangle covers (bounding rows, edge functions)
        t = uv[p.loop_start:p.loop_start + 3]
        x0, y0 = np.floor(t.min(0)).astype(int); x1, y1 = np.ceil(t.max(0)).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, w - 1), min(y1, h - 1)
        if x1 < x0 or y1 < y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        e = [(t[(i + 1) % 3, 0] - t[i, 0]) * (Y - t[i, 1]) - (t[(i + 1) % 3, 1] - t[i, 1]) * (X - t[i, 0]) for i in range(3)]
        used[y0:y1 + 1, x0:x1 + 1] |= ((e[0] >= 0) & (e[1] >= 0) & (e[2] >= 0)) | ((e[0] <= 0) & (e[1] <= 0) & (e[2] <= 0))
    px = np.empty(w * h * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(h, w, 4)
    # push-pull: average the painted texels into ever smaller copies, then fill every empty texel
    # from the smallest copy that has a colour for it
    levels = [(px * used[..., None], used.astype('f'))]
    while levels[-1][0].shape[0] > 1:
        c, m = levels[-1]; hh, ww = c.shape[0] // 2, c.shape[1] // 2
        levels.append((c.reshape(hh, 2, ww, 2, 4).sum((1, 3)), m.reshape(hh, 2, ww, 2).sum((1, 3))))
    fill = levels[-1][0] / max(levels[-1][1].max(), 1e-6)
    for c, m in reversed(levels[:-1]):
        fill = fill.repeat(2, 0).repeat(2, 1)
        has = m > 0
        fill[has] = c[has] / m[has][:, None]
    px = fill.astype('f')
    im.pixels.foreach_set(px.ravel()); im.update()


bpy.context.view_layer.objects.active = knife
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.mesh.remove_doubles(threshold=1e-6) # the file splits vertices along texture seams; unwelded, simplifying tears the seams open
bpy.ops.object.mode_set(mode='OBJECT')
def shrink(size):
    for im in bpy.data.images:
        if im.size[0] > size: im.scale(size, size); spread(im, knife.data)
shrink(a.tex)
for im in bpy.data.images:
    if im.name.startswith('ORM') and a.rough:
        px = np.empty(im.size[0] * im.size[1] * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(-1, 4)
        px[:, 1] = a.rough + px[:, 1] * (1 - a.rough)
        im.pixels.foreach_set(px.ravel()); im.update()

def triangles(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
def decimate(o, target):
    n = triangles(o)
    if n > target:
        m = o.modifiers.new('d', 'DECIMATE'); m.ratio = target / n
        bpy.context.view_layer.objects.active = o
        for x in bpy.context.scene.objects: x.select_set(x == o)
        bpy.ops.object.modifier_apply(modifier='d')
    for p in o.data.polygons: p.use_smooth = True
far = knife.copy(); far.data = knife.data.copy(); far.name = far.data.name = 'far'
bpy.context.collection.objects.link(far)
knife.name = knife.data.name = 'body'
for o in list(bpy.context.scene.objects):
    if o is not knife and o is not far: bpy.data.objects.remove(o)
def write(path, tris, quality):
    decimate(knife, tris); decimate(far, a.far)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_yup=True,
                              export_image_format='JPEG', export_image_quality=quality, export_animations=False)
write(a.out, a.tris, 88)
for o in (knife, far):
    lo, hi = bounds(o.data.vertices)
    print(f'{o.name}: {triangles(o)} tris, x {lo.x:.3f}..{hi.x:.3f}, y {lo.z:.3f}..{hi.z:.3f}, z {-hi.y:.3f}..{-lo.y:.3f}')
# Phones: under half the triangles and pictures half the size
shrink(a.tex // 2)
write(a.out.replace('.glb', '-low.glb'), a.tris * 2 // 5, 84)
