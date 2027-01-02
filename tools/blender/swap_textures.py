# Puts the pictures of a repainted model (Meshy retexture with the original UVs kept) into the rigged raw model.
# usage: python3 swap_textures.py rigged.glb repainted.glb out.glb
import json, struct, sys
def load(n):
    d = open(n, 'rb').read(); l = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + l]); o = 20 + l
    return j, bytearray(d[o + 8:o + 8 + struct.unpack('<I', d[o:o + 4])[0]])
def img(j, b, i):
    v = j['bufferViews'][j['images'][i]['bufferView']]; o = v.get('byteOffset', 0)
    return bytes(b[o:o + v['byteLength']]), j['images'][i].get('mimeType')
rig, rb = load(sys.argv[1]); new, nb = load(sys.argv[2])
src = lambda j, t: j['textures'][t['index']]['source']
mr, mn = rig['materials'][0], new['materials'][0]
pairs = [(src(rig, mr['pbrMetallicRoughness']['baseColorTexture']), src(new, mn['pbrMetallicRoughness']['baseColorTexture'])),
         (src(rig, mr['pbrMetallicRoughness']['metallicRoughnessTexture']), src(new, mn['pbrMetallicRoughness']['metallicRoughnessTexture'])),
         (src(rig, mr['normalTexture']), src(new, mn['normalTexture']))]
for to, frm in pairs:
    data, mime = img(new, nb, frm)
    while len(rb) % 4: rb.append(0)
    rig['bufferViews'].append({'buffer': 0, 'byteOffset': len(rb), 'byteLength': len(data)}); rb += data
    rig['images'][to]['bufferView'] = len(rig['bufferViews']) - 1; rig['images'][to]['mimeType'] = mime
while len(rb) % 4: rb.append(0)
rig['buffers'][0]['byteLength'] = len(rb)
js = json.dumps(rig, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
open(sys.argv[3], 'wb').write(b'glTF' + struct.pack('<II', 2, 28 + len(js) + len(rb)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(rb)) + b'BIN\0' + bytes(rb))
