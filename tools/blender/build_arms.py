"""Turns the two generated arms (a gloved fist and a cupped support hand, each with a sleeve to
the elbow) into the game's hands.glb.

  A="--scale 0.40 --grip-at 0.045 0 0.159 --grip-cut 0.1 --hold-roll -40 --hold-at 0.025 0.01 0.13 --hold-cut 0.08"
  python tools/blender/build_arms.py grip.glb hold.glb public/models/hands.glb $A
  python tools/blender/build_arms.py grip.glb hold.glb public/models/hands-low.glb $A --tris 3500 --tex 512

The numbers in A fit the two arms that are in the game now (the offsets put the hole of the fist and
the middle of the palm at the origin, the cuts follow the glove straps); another source needs its own.

Needs Python 3.13 with `pip install bpy numpy`.
Output meshes, in metres, in the space of arm() and hold() in models.js:
  gripHand, gripSleeve  a RIGHT fist: the gripped handle stands along y through the origin, the
                        fingers wrap round its front (-z), the forearm runs back towards +z
  holdHand, holdSleeve  a LEFT open hand: the middle of the palm is at the origin and faces up (+y),
                        the fingers reach forward (-z) and curl up, the forearm runs back towards +z
The game mirrors them for the other side. The pictures are made grey and bright on purpose: the
game colours glove and sleeve to the character (applyHands in people.js).
"""
import argparse, math, sys
import bpy, bmesh
import numpy as np
from mathutils import Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument('grip'); ap.add_argument('hold'); ap.add_argument('out')
ap.add_argument('--tex', type=int, default=1024)
ap.add_argument('--tris', type=int, default=9000, help='triangles per arm')
ap.add_argument('--scale', type=float, default=0.44, help='the generated arm is about one unit long')
ap.add_argument('--stretch', type=float, default=1.9, help='the sleeve is drawn out so that its end stays out of view')
# per arm, in game axes after scaling: where the grip point is, where the glove ends, a roll about the forearm
ap.add_argument('--grip-at', type=float, nargs=3, default=(0.0, 0.0, 0.17))
ap.add_argument('--grip-cut', type=float, default=0.075)
ap.add_argument('--grip-roll', type=float, default=0)
ap.add_argument('--hold-at', type=float, nargs=3, default=(0.0, 0.0, 0.16))
ap.add_argument('--hold-cut', type=float, default=0.09)
ap.add_argument('--hold-roll', type=float, default=0)
a = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
G = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # game (x, y, z) -> Blender (x, -z, y)

def co(me):
    v = np.empty(len(me.vertices) * 3, 'f'); me.vertices.foreach_get('co', v); return v.reshape(-1, 3)

def grey(img, size):
    """Grey and bright, so that a colour laid over it comes out as that colour with the detail in it."""
    if img.size[0] > size: img.scale(size, size)
    p = np.empty(img.size[0] * img.size[1] * 4, 'f'); img.pixels.foreach_get(p); p = p.reshape(-1, 4)
    lum = p[:, 0] * 0.3 + p[:, 1] * 0.59 + p[:, 2] * 0.11
    k = 0.8 / max(1e-4, float(np.percentile(lum, 80)))
    lum = np.clip(lum * k, 0, 1) ** 1.25      # a little more contrast in the seams and folds
    p[:, 0] = p[:, 1] = p[:, 2] = lum
    img.pixels.foreach_set(p.ravel()); img.update()

def arm(src, name, at, cut, roll):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=src)
    meshes = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    for o in bpy.data.objects: o.select_set(o in meshes)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.data.transform(ob.matrix_world); ob.parent = None; ob.matrix_world = Matrix.Identity(4)
    for o in [o for o in bpy.data.objects if o not in before and o is not ob]: bpy.data.objects.remove(o)
    # the source has the hand towards game +z: half a turn about y, then the roll about the forearm
    ob.data.transform(Matrix.Rotation(math.pi, 4, 'Z'))
    ob.data.transform(Matrix.Rotation(math.radians(roll), 4, 'Y'))
    ob.data.transform(Matrix.Scale(a.scale, 4))
    ob.data.transform(G.inverted())            # now the mesh is in game axes
    ob.data.transform(Matrix.Translation(at))
    # weld, thin out
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.to_mesh(ob.data); bm.free()
    m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, a.tris / sum(len(p.vertices) - 2 for p in ob.data.polygons))
    bpy.context.view_layer.objects.active = ob; bpy.ops.object.modifier_apply(modifier='d')
    # the sleeve is drawn out behind the cuff
    z0 = cut + 0.03
    for v in ob.data.vertices:
        if v.co.z > z0: v.co.z = z0 + (v.co.z - z0) * a.stretch
    for p in ob.data.polygons: p.use_smooth = True
    # glove and sleeve are separate meshes: the game colours them differently
    sleeve = ob.copy(); sleeve.data = ob.data.copy(); bpy.context.collection.objects.link(sleeve)
    for o, far in ((ob, True), (sleeve, False)):
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.calc_center_median().z > cut) == far], context='FACES')
        bm.to_mesh(o.data); bm.free()
    ob.name = ob.data.name = name + 'Hand'; sleeve.name = sleeve.data.name = name + 'Sleeve'
    for o in (ob, sleeve):
        o.data.transform(G)                    # back to Blender axes for the export
        c = co(o.data)
        print(f'{o.name}: {len(o.data.polygons)} tris, x {c[:,0].min():.3f}..{c[:,0].max():.3f}, y {c[:,2].min():.3f}..{c[:,2].max():.3f}, z {(-c[:,1]).min():.3f}..{(-c[:,1]).max():.3f}')
    # one picture and its relief; no gloss map (the game sets how rough cloth and glove are)
    mat = ob.data.materials[0]; nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    for s in ('Metallic', 'Roughness'):
        for l in list(bsdf.inputs[s].links): nt.links.remove(l)
    bsdf.inputs['Metallic'].default_value = 0; bsdf.inputs['Roughness'].default_value = 0.85
    for n in nt.nodes:
        if n.type != 'TEX_IMAGE' or not n.image: continue
        if any(l.to_socket.name == 'Base Color' for l in n.outputs['Color'].links): grey(n.image, a.tex)
        elif n.image.size[0] > a.tex: n.image.scale(a.tex, a.tex)
    return ob, sleeve

keep = [*arm(a.grip, 'grip', a.grip_at, a.grip_cut, a.grip_roll), *arm(a.hold, 'hold', a.hold_at, a.hold_cut, a.hold_roll)]
for o in list(bpy.data.objects):
    if o not in keep: bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=a.out, export_format='GLB', export_apply=True, export_yup=True,
                          export_image_format='JPEG', export_image_quality=82, export_animations=False)
