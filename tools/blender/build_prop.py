"""Turns a raw generated prop (furniture, street clutter; one mesh, big textures) into a light GLB
for the maps: public/models/props/<name>.glb.

  python tools/blender/build_prop.py raw.glb public/models/props/armchair.glb --tris 3000

Needs Python 3.13 with `pip install bpy` (or run it with `blender --background --python ... --`).
Output: one mesh `prop`, standing on y = 0, centred in x and z, 1 m tall, its front towards +z.
The game stretches it to the box given for it in public/map-models.js, so only proportions matter here.
"""
import argparse, math, sys
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--tris', type=int, default=3000)
ap.add_argument('--tex', type=int, default=1024, help='colour texture; relief and roughness get half of it')
ap.add_argument('--turn', type=float, default=-90, help='degrees about the vertical, to bring the front to +z (generated models face +x)')
ap.add_argument('--rough', type=float, default=0.3, help='lifts the roughness: generated finishes are too glossy')
ap.add_argument('--metal', type=float, default=1, help='scales the metalness: bare steel turns black where there is little to reflect (indoors)')
ap.add_argument('--sharp', type=float, default=0, help='degrees: edges folded harder than this stay crisp (for furniture with flat sides); 0 = smooth everywhere')
ap.add_argument('--low', type=float, default=0.4, help='share of the triangles kept in <name>-low.glb; 0 = do not write it')
a = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a.src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
if not meshes: raise SystemExit('no mesh in ' + a.src)
for o in bpy.context.scene.objects: o.select_set(o in meshes)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
prop = bpy.context.view_layer.objects.active
prop.data.transform(prop.matrix_world); prop.parent = None; prop.matrix_world = Matrix.Identity(4)

def bounds(me):
    c = [v.co for v in me.vertices]
    return Vector(map(min, *c)), Vector(map(max, *c))
# Blender is z-up: game (x, y, z) = Blender (x, z, -y)
prop.data.transform(Matrix.Rotation(math.radians(a.turn), 4, 'Z'))
lo, hi = bounds(prop.data)
k = 1 / (hi.z - lo.z)
prop.data.transform(Matrix.Translation((-(lo.x + hi.x) / 2 * k, -(lo.y + hi.y) / 2 * k, -lo.z * k)) @ Matrix.Scale(k, 4))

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

bpy.context.view_layer.objects.active = prop
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.mesh.remove_doubles(threshold=1e-5) # the file splits vertices along texture seams; unwelded, simplifying tears the seams open
bpy.ops.object.mode_set(mode='OBJECT')
for im in bpy.data.images:
    size = a.tex if im.name.startswith('Color') else a.tex // 2
    if im.size[0] > size: im.scale(size, size)
    spread(im, prop.data)

n = sum(len(p.vertices) - 2 for p in prop.data.polygons)
if n > a.tris:
    m = prop.modifiers.new('d', 'DECIMATE'); m.ratio = a.tris / n
    bpy.ops.object.modifier_apply(modifier='d')
for p in prop.data.polygons: p.use_smooth = True
if a.sharp: prop.data.set_sharp_from_angle(angle=math.radians(a.sharp))
prop.name = prop.data.name = 'prop'

for im in bpy.data.images:
    if im.name.startswith('ORM') and (a.rough or a.metal < 1):
        px = np.empty(im.size[0] * im.size[1] * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(-1, 4)
        px[:, 1] = a.rough + px[:, 1] * (1 - a.rough)
        px[:, 2] *= a.metal
        im.pixels.foreach_set(px.ravel()); im.update()
for o in list(bpy.context.scene.objects):
    if o is not prop: bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=a.out, export_format='GLB', export_apply=True, export_yup=True,
                          export_image_format='JPEG', export_image_quality=82, export_animations=False)
# Phones get <name>-low.glb: under half the triangles, a smaller picture and no relief or gloss maps
if a.low:
    m = prop.modifiers.new('d', 'DECIMATE'); m.ratio = a.low
    bpy.ops.object.modifier_apply(modifier='d')
    for mat in prop.data.materials:
        bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        for name in ('Normal', 'Roughness', 'Metallic'):
            for l in list(bsdf.inputs[name].links): mat.node_tree.links.remove(l)
        bsdf.inputs['Roughness'].default_value = 0.8; bsdf.inputs['Metallic'].default_value = 0
    for im in bpy.data.images:
        if im.name.startswith('Color'): im.scale(a.tex // 2, a.tex // 2)
    bpy.ops.export_scene.gltf(filepath=a.out.replace('.glb', '-low.glb'), export_format='GLB', export_apply=True, export_yup=True,
                              export_image_format='JPEG', export_image_quality=80, export_animations=False)
lo, hi = bounds(prop.data)
print(f'{a.out}: {len(prop.data.polygons)} tris, width {hi.x - lo.x:.3f}, height {hi.z - lo.z:.3f}, depth {hi.y - lo.y:.3f}')
