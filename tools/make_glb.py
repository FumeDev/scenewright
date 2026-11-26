"""Writes examples/media/mug.glb: a small two-material model (a lathed mug and its handle).

It exists so the glTF importer has a real file to read: two meshes on two nodes (one with a
transform), two materials, no normals on the handle (the importer must compute them), and
centimeter units (so `height:` normalization is exercised).
"""
import json, math, struct, sys

def lathe(profile, segments=48):
    pos, idx = [], []
    for (r, y) in profile:
        for s in range(segments + 1):
            a = 2 * math.pi * s / segments
            pos.append((r * math.sin(a), y, r * math.cos(a)))
    n = segments + 1
    for j in range(len(profile) - 1):
        for s in range(segments):
            a, b, c, d = j * n + s, j * n + s + 1, (j + 1) * n + s, (j + 1) * n + s + 1
            idx += [a, b, d, a, d, c]
    return pos, idx

def torus_arc(R, r, start, end, segments=32, sides=14):
    pos, idx = [], []
    for j in range(segments + 1):
        t = start + (end - start) * j / segments
        cx, cy = R * math.cos(t), R * math.sin(t)
        for i in range(sides + 1):
            p = 2 * math.pi * i / sides
            pos.append((cx + r * math.cos(p) * math.cos(t), cy + r * math.cos(p) * math.sin(t), r * math.sin(p)))
    n = sides + 1
    for j in range(segments):
        for i in range(sides):
            a, b, c, d = j * n + i, j * n + i + 1, (j + 1) * n + i, (j + 1) * n + i + 1
            idx += [a, c, d, a, d, b]
    return pos, idx

def normals(pos, idx):
    acc = [[0.0, 0.0, 0.0] for _ in pos]
    for t in range(0, len(idx), 3):
        a, b, c = (pos[idx[t + k]] for k in range(3))
        u = [b[k] - a[k] for k in range(3)]; w = [c[k] - a[k] for k in range(3)]
        n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
        for k in range(3):
            for q in range(3): acc[idx[t + k]][q] += n[q]
    out = []
    for n in acc:
        l = math.sqrt(sum(x * x for x in n)) or 1.0
        out.append(tuple(x / l for x in n))
    return out

# Centimeters. Outer wall up, over the lip, down the inside, across the inner floor.
body_pos, body_idx = lathe([(0.0, 0.0), (3.6, 0.0), (4.0, 0.4), (4.0, 9.2), (3.85, 9.5), (3.6, 9.2), (3.6, 0.9), (0.0, 0.9)])
body_nrm = normals(body_pos, body_idx)
handle_pos, handle_idx = torus_arc(2.6, 0.55, -math.pi / 2, math.pi / 2)

blob = bytearray()
views, accessors = [], []
def add(data, fmt, target, type_, count, comp, minmax=None):
    while len(blob) % 4: blob.append(0)
    off = len(blob)
    blob.extend(struct.pack("<" + fmt * (len(data)), *data))
    views.append({"buffer": 0, "byteOffset": off, "byteLength": len(blob) - off, "target": target})
    acc = {"bufferView": len(views) - 1, "componentType": comp, "count": count, "type": type_}
    if minmax: acc.update(minmax)
    accessors.append(acc)
    return len(accessors) - 1

def flat(vs): return [c for v in vs for c in v]
def mm(vs): return {"min": [min(v[k] for v in vs) for k in range(3)], "max": [max(v[k] for v in vs) for k in range(3)]}

bp = add(flat(body_pos), "f", 34962, "VEC3", len(body_pos), 5126, mm(body_pos))
bn = add(flat(body_nrm), "f", 34962, "VEC3", len(body_nrm), 5126)
bi = add(body_idx, "I", 34963, "SCALAR", len(body_idx), 5125)
hp = add(flat(handle_pos), "f", 34962, "VEC3", len(handle_pos), 5126, mm(handle_pos))
hi = add(handle_idx, "I", 34963, "SCALAR", len(handle_idx), 5125)

doc = {
    "asset": {"version": "2.0", "generator": "scenewright tools/make_glb.py"},
    "scene": 0, "scenes": [{"nodes": [0, 1]}],
    "nodes": [
        {"name": "body", "mesh": 0},
        {"name": "handle", "mesh": 1, "translation": [4.1, 4.9, 0.0]},  # the node transform must be applied
    ],
    "meshes": [
        {"name": "body", "primitives": [{"attributes": {"POSITION": bp, "NORMAL": bn}, "indices": bi, "material": 0}]},
        {"name": "handle", "primitives": [{"attributes": {"POSITION": hp}, "indices": hi, "material": 1}]},
    ],
    "materials": [
        {"name": "glaze", "pbrMetallicRoughness": {"baseColorFactor": [0.05, 0.22, 0.55, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.18}},
        {"name": "brass", "pbrMetallicRoughness": {"baseColorFactor": [0.9, 0.62, 0.25, 1.0], "metallicFactor": 1.0, "roughnessFactor": 0.3}},
    ],
    "buffers": [{"byteLength": len(blob)}], "bufferViews": views, "accessors": accessors,
}
js = json.dumps(doc, separators=(",", ":")).encode()
js += b" " * ((4 - len(js) % 4) % 4)
while len(blob) % 4: blob.append(0)
out = sys.argv[1] if len(sys.argv) > 1 else "examples/media/mug.glb"
with open(out, "wb") as f:
    f.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + 8 + len(blob)))
    f.write(struct.pack("<I4s", len(js), b"JSON")); f.write(js)
    f.write(struct.pack("<I4s", len(blob), b"BIN\0")); f.write(blob)
print(f"wrote {out}: {len(body_idx)//3 + len(handle_idx)//3} triangles")
