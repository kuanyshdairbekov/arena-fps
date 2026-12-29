"""Packs animation clips for the soldiers into public/models/soldiers/clips.json.

  python tools/anim/build_clips.py public/models/soldiers/clips.json fall_back=raw/183.glb fall_front=raw/184.glb ...

Each input is a soldier GLB that the rigging service returned with one clip from its library
(generate_3d, use_case rigging, enable_animation, animation_action_id). All soldiers have the same
bones, so one set of clips serves every model: the game refits a clip to each skeleton when it loads
(public/soldier-anim.js). Only what that needs is kept: the source skeleton's rest pose and, per clip,
every bone's rotation and the hips' travel at 30 frames a second. Needs numpy only.
"""
import base64, json, struct, sys
import numpy as np

FPS = 30
COMP = {5126: ('f', 4), 5123: ('H', 2), 5125: ('I', 4)}
NUM = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}

def load(path):
    d = open(path, 'rb').read()
    n, _ = struct.unpack('<II', d[12:20])
    return json.loads(d[20:20 + n]), d[20 + n + 8:]

def acc(j, bin_, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
    fmt, size = COMP[a['componentType']]; k = NUM[a['type']]
    off = v.get('byteOffset', 0) + a.get('byteOffset', 0); stride = v.get('byteStride', size * k)
    out = np.empty((a['count'], k), np.float32)
    for r in range(a['count']):
        out[r] = struct.unpack_from('<' + fmt * k, bin_, off + r * stride)
    return out

def sample(times, vals, t, quat):
    i = np.clip(np.searchsorted(times, t, side='right') - 1, 0, len(times) - 2)
    f = np.clip((t - times[i]) / np.maximum(1e-9, times[i + 1] - times[i]), 0, 1)[:, None]
    a, b = vals[i], vals[i + 1]
    if quat:
        b = np.where((a * b).sum(1, keepdims=True) < 0, -b, b)
    out = a + (b - a) * f
    return out / np.linalg.norm(out, axis=1, keepdims=True) if quat else out

def qmul(a, b):
    ax, ay, az, aw = a.T; bx, by, bz, bw = b.T
    return np.stack([aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw, aw*bw-ax*bx-ay*by-az*bz], 1)

def qrot(q, v):
    u, w = q[:, :3], q[:, 3:]
    return v + 2 * np.cross(u, np.cross(u, v) + w * v)

def feet(q, h, names, parent, offs):
    """Left foot minus right foot in the model's space, for every frame."""
    Q, P = {}, {}
    for b, nm in enumerate(names):
        if parent[b] < 0: Q[b], P[b] = q[:, b], h
        else:
            p = parent[b]
            Q[b] = qmul(Q[p], q[:, b]); P[b] = P[p] + qrot(Q[p], np.tile(offs[b], (len(q), 1)))
    return P[names.index('LeftFoot')] - P[names.index('RightFoot')]

def resample(a, n, quat):
    """A loop of len(a) frames as n evenly spaced frames plus the first one again."""
    m = len(a); x = np.arange(n + 1) * m / n; i = np.floor(x).astype(int) % m; f = (x - np.floor(x))
    f = f.reshape((-1,) + (1,) * (a.ndim - 1)); u, v = a[i], a[(i + 1) % m]
    if quat: v = np.where((u * v).sum(-1, keepdims=True) < 0, -v, v)
    out = u + (v - u) * f
    return out / np.linalg.norm(out, axis=-1, keepdims=True) if quat else out

CYCLE = 32  # frames in one stored walk cycle (two steps)
out_path, pairs = sys.argv[1], [p.split('=') for p in sys.argv[2:]]
pack = None
for name, path in pairs:
    j, bin_ = load(path)
    nodes = j['nodes']; joints = j['skins'][0]['joints']
    names = [nodes[i]['name'] for i in joints]
    parent = {c: i for i, nd in enumerate(nodes) for c in nd.get('children', [])}
    if pack is None:
        arm = parent[joints[names.index('Hips')]]
        while arm in parent and 'scale' not in nodes[arm]: arm = parent[arm]
        pack = {'fps': FPS, 'bones': names, 'unit': nodes[arm].get('scale', [1])[0],
                'parent': [names.index(nodes[parent[i]]['name']) if nodes[parent[i]]['name'] in names else -1 for i in joints],
                'rest': [[round(x, 5) for x in nodes[i].get('rotation', [0, 0, 0, 1])] for i in joints],
                'hips': [round(x, 4) for x in nodes[joints[names.index('Hips')]]['translation']], 'clips': {}}
    if names != pack['bones'] and set(pack['bones']) <= set(names):
        # a later version of the rigging service adds end bones (hands, toes): they are left out
        joints = [joints[names.index(n)] for n in pack['bones']]; names = list(pack['bones'])
    assert names == pack['bones'], f'{path}: different skeleton'
    drift = max(abs(abs(sum(x * y for x, y in zip(nodes[i].get('rotation', [0, 0, 0, 1]), pack['rest'][b]))) - 1) for b, i in enumerate(joints))
    if drift > 0.03: print(f'  note: {path}: its rest pose differs from the first clip by {drift:.3f}')
    an = j['animations'][0]
    rot, hip, end = {}, None, 0
    for ch in an['channels']:
        s = an['samplers'][ch['sampler']]
        nm = nodes[ch['target']['node']]['name']
        if nm not in names: continue
        if ch['target']['path'] == 'rotation': rot[nm] = (acc(j, bin_, s['input'])[:, 0], acc(j, bin_, s['output']))
        elif ch['target']['path'] == 'translation' and nm == 'Hips': hip = (acc(j, bin_, s['input'])[:, 0], acc(j, bin_, s['output']))
        end = max(end, j['accessors'][s['input']]['max'][0])
    t = np.arange(0, end + 1e-6, 1 / FPS, dtype=np.float32)
    q = np.empty((len(t), len(names), 4), np.float32)
    for b, nm in enumerate(names):
        q[:, b] = sample(*rot[nm], t, True) if nm in rot else np.array(pack['rest'][b], np.float32)
    top = parent[joints[names.index('Hips')]]
    while top in parent and 'scale' not in nodes[top]: top = parent[top]
    if hip:  # the service has written some clips in centimetres and later ones in metres: all go to the first clip's unit
        h = sample(*hip, t, False) * (nodes[top].get('scale', [1])[0] / pack['unit'])
    else: h = np.tile(np.array(pack['hips'], np.float32), (len(t), 1))
    kind = ''
    if ':' in name:
        # walk:name   one walk or run cycle on the spot: starts with the left foot furthest forward, CYCLE frames
        # side:name   the same for a sideways step: starts with the feet furthest apart
        # loop:name   any other loop (standing): the end is eased into the start
        # pose:name@f one frame held (the middle of a jump), f from 0 to 1 through the clip
        kind, name = name.split(':')
        offs = [np.array(nodes[i].get('translation', [0, 0, 0]), np.float32) * (nodes[top].get('scale', [1])[0] / pack['unit']) for i in joints]
        if kind == 'pose':
            name, at = name.split('@'); f = int(round(float(at) * (len(t) - 1)))
            q, h = q[[f, f]], h[[f, f]]
        elif kind == 'loop':
            k = min(12, len(t) // 4)
            w = (np.arange(k) + 1) / (k + 1)
            for i in range(k):  # the last frames lean towards the first one
                a, b = q[len(t) - k + i], q[0]
                b = np.where((a * b).sum(-1, keepdims=True) < 0, -b, b)
                m = a + (b - a) * w[i]; q[len(t) - k + i] = m / np.linalg.norm(m, axis=-1, keepdims=True)
                h[len(t) - k + i] += (h[0] - h[len(t) - k + i]) * w[i]
            q, h = np.concatenate([q, q[:1]]), np.concatenate([h, h[:1]])
        else:
            q, h = q[:-1] if np.abs(q[-1] - q[0]).max() < 0.02 else q, h[:len(q) - 1] if np.abs(q[-1] - q[0]).max() < 0.02 else h
            d = feet(q, h, names, pack['parent'], offs)[:, 0 if kind == 'side' else 2]
            start = int(np.argmax(d))
            q, h = np.roll(q, -start, 0), np.roll(h, -start, 0)
            q, h = resample(q, CYCLE, True), resample(h, CYCLE, False)
        if kind != 'pose':  # on the spot: only the bob of the hips is kept
            h[:, 0] += pack['hips'][0] - h[:, 0].mean(); h[:, 2] += pack['hips'][2] - h[:, 2].mean()
        q, h, t = q.astype(np.float32), h.astype(np.float32), t[:len(q)]
    pack['clips'][name] = {
        'n': len(q), 'src': an.get('name', ''), **({'kind': kind} if kind else {}),
        'q': base64.b64encode(np.round(q * 32767).astype('<i2').tobytes()).decode(),
        'hip': base64.b64encode(h.astype('<f4').tobytes()).decode(),
    }
    print(name, len(t), 'frames', f'{end:.2f}s')
json.dump(pack, open(out_path, 'w'), separators=(',', ':'))
print(out_path, len(json.dumps(pack)) // 1024, 'KB')
