#!/usr/bin/env python3
"""Unpack a local glTF 2.0 or GLB into asset.json and adjacent image files.

Usage: python3 tools/sw_import.py SOURCE OUTPUT_DIR
Requires only Python's standard library. Never fetches a URI or runs an
external program. The caller chooses a fresh, trusted destination directory.
"""
import base64
import binascii
import json
import math
import struct
import sys
from pathlib import Path
from urllib.parse import unquote

MAX_BYTES = 512 * 1024 * 1024
MAX_VALUES = 12_000_000
TYPES = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
UNSIGNED = (5121, 5123, 5125)
IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


def check(ok, message):
    if not ok:
        raise ValueError(message)


def integer(value, label="index", minimum=0):
    check(type(value) is int and value >= minimum, "invalid %s: %r" % (label, value))
    return value


def number(x):
    check(type(x) in (int, float) and math.isfinite(x), "expected finite number")
    return x


def vector(value, size):
    check(isinstance(value, list) and len(value) == size, "expected %s values" % size)
    return [number(x) for x in value]


def unit(v):
    n = math.sqrt(sum(x*x for x in v))
    check(n > 1e-15, "degenerate direction or quaternion")
    return [x/n for x in v]


def cross(a, b):
    return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]


def dot(a, b):
    return sum(x*y for x, y in zip(a, b))


def decompose(matrix):
    """glTF stores column-major T R S. Preserve reflections in signed X."""
    m = vector(matrix, 16)
    check([m[3], m[7], m[11], m[15]] == [0, 0, 0, 1], "non-affine node matrix")
    cols = [m[i:i+3] for i in (0, 4, 8)]
    scale = [math.sqrt(dot(c, c)) for c in cols]
    c = [unit(v) if s else None for v, s in zip(cols, scale)]
    # A collapsed axis has no unique rotation. Complete the surviving basis.
    if not any(c):
        return m[12:15], [0, 0, 0, 1], scale
    if c.count(None) == 2:
        i = next(i for i in range(3) if c[i])
        ref = [1, 0, 0] if abs(c[i][0]) < .8 else [0, 1, 0]
        c[(i+1) % 3] = unit(cross(c[i], ref))
    if None in c:
        i = c.index(None)
        c[i] = unit(cross(c[(i+1) % 3], c[(i+2) % 3]))
    if dot(cross(c[0], c[1]), c[2]) < 0:
        scale[0] *= -1
        c[0] = [-n for n in c[0]]
    check(all(abs(dot(c[i], c[i-1])) < 1e-4 for i in range(3)),
          "sheared matrix cannot be represented by glTF TRS")
    # Recover the largest quaternion component first, stable near half turns.
    trace = c[0][0]+c[1][1]+c[2][2]
    q = [0.] * 4
    if trace > 0:
        q[3] = .5 * math.sqrt(1+trace)
        for i in range(3):
            j, k = (i+1) % 3, (i+2) % 3
            q[i] = (c[j][k]-c[k][j])/(4*q[3])
    else:
        i = max(range(3), key=lambda n: c[n][n])
        j, k = (i+1) % 3, (i+2) % 3
        q[i] = .5 * math.sqrt(1-trace+2*c[i][i])
        q[j] = (c[j][i]+c[i][j])/(4*q[i])
        q[k] = (c[k][i]+c[i][k])/(4*q[i])
        q[3] = (c[j][k]-c[k][j])/(4*q[i])
    return m[12:15], unit(q), scale


def read_file(path, remaining):
    check(path.is_file(), "expected a regular file: %s" % path.name)
    check(path.stat().st_size <= remaining, "asset byte limit exceeded")
    with path.open("rb") as f:
        data = f.read(remaining+1)
    check(len(data) <= remaining, "asset byte limit exceeded")
    return data


def parse(data):
    binary = None
    if data[:4] == b"glTF":
        check(len(data) >= 20, "truncated GLB header")
        version, length = struct.unpack_from("<II", data, 4)
        check(version == 2 and length == len(data), "invalid GLB version or byte length")
        offset, text = 12, None
        while offset < length:
            check(offset+8 <= length, "truncated chunk header")
            size, kind = struct.unpack_from("<I4s", data, offset)
            offset += 8
            check(size % 4 == 0 and offset+size <= length, "invalid chunk length")
            check(text is not None or kind == b"JSON", "GLB must start with JSON")
            if kind == b"JSON":
                check(text is None, "duplicate GLB JSON")
                text = data[offset:offset+size]
            elif kind == b"BIN\0":
                check(binary is None, "duplicate GLB binary")
                binary = memoryview(data)[offset:offset+size]
            offset += size
    else:
        text = data
    doc = json.loads(text.decode("utf-8-sig"))
    check(doc.get("asset", {}).get("version") == "2.0", "expected glTF 2.0")
    return doc, binary


def item(items, idx, name):
    check(integer(idx, name) < len(items), "out of range %s %s" % (name, idx))
    return items[idx]


def label(obj, kind, i):
    name = obj.get("name") or "%s_%d" % (kind, i)
    check(isinstance(name, str), "expected string name")
    return name


class Importer:
    def __init__(self, source):
        source = Path(source).resolve(strict=True)
        self.root = source.parent
        raw = read_file(source, MAX_BYTES)
        self.doc, binary = parse(raw)
        self.remaining = MAX_BYTES-len(raw)
        self.values = MAX_VALUES
        self.buffers = []
        self.accessors = {}
        self.images = {}
        self.warnings = []
        supported = {"KHR_mesh_quantization", "KHR_materials_unlit",
                     "KHR_materials_emissive_strength", "KHR_texture_transform",
                     "EXT_texture_webp"}
        for ext in self.doc.get("extensionsRequired", []):
            check(ext in supported, "unsupported required extension %s; export uncompressed glTF" % ext)
        for ext in self.doc.get("extensionsUsed", []):
            if ext not in supported:
                self.warn("Optional %s ignored; using core glTF fallback" % ext)
        for i, buf in enumerate(self.doc.get("buffers", [])):
            size = integer(buf["byteLength"], "buffer size", 1)
            if "uri" in buf:
                data = self.resource(buf["uri"])
            else:
                check(i == 0 and binary is not None, "missing binary buffer %d" % i)
                data = binary
            check(len(data) >= size, "short buffer %d" % i)
            self.buffers.append(memoryview(data)[:size])

    def warn(self, text):
        if text not in self.warnings:
            self.warnings.append(text)

    def resource(self, uri):
        check(isinstance(uri, str) and uri, "empty resource URI")
        if uri.startswith("data:"):
            header, sep, body = uri.partition(",")
            check(sep and header.lower().endswith(";base64"), "expected base64 data URI")
            data = base64.b64decode(body, validate=True)
        else:
            # Decode exactly once. Reject URL schemes, drives, UNC, absolute
            # paths, traversal and symlink escapes even on relative paths.
            name = unquote(uri, errors="strict")
            check(name and not name.startswith("/") and ".." not in name.split("/")
                  and not any(c in name for c in ":\\?#\0")
                  and not any(ord(c) < 32 for c in name), "unsafe external resource URI")
            target = (self.root/name).resolve()
            check(self.root in target.parents, "resource escapes source directory")
            data = read_file(target, self.remaining)
        self.remaining -= len(data)
        check(self.remaining >= 0, "asset byte limit exceeded")
        return data

    def get(self, kind, index):
        return item(self.doc.get(kind, []), index, kind)

    def view(self, index):
        desc = self.get("bufferViews", index)
        b = item(self.buffers, desc["buffer"], "buffer")
        start = integer(desc.get("byteOffset", 0), "view offset")
        size = integer(desc["byteLength"], "view length", 1)
        check(start+size <= len(b), "bufferView %d exceeds buffer" % index)
        return b[start:start+size]

    def read_rows(self, spec, fmt, count, packed=False):
        i = spec["bufferView"]
        view = self.view(i)
        start = integer(spec.get("byteOffset", 0), "accessor offset")
        codec = struct.Struct("<"+fmt)
        stride = codec.size if packed else integer(self.get("bufferViews", i).get("byteStride", codec.size))
        check(stride >= codec.size and start+stride*(count-1)+codec.size <= len(view),
              "accessor exceeds bufferView %d or has bad stride" % i)
        return [list(codec.unpack_from(view, start+j*stride)) for j in range(count)]

    def read(self, index, kind, types=None):
        a = self.get("accessors", index)
        ct = a["componentType"]
        check(a["type"] == kind and ct in TYPES and (not types or ct in types),
              "invalid accessor %d, expected %s" % (index, kind))
        count, width = integer(a["count"], "accessor count", 1), WIDTH[kind]
        # Charge per use so repeated references cannot expand a small source
        # into an arbitrarily large manifest.
        self.values -= count*width
        check(self.values >= 0, "decoded component limit exceeded")
        if index in self.accessors:
            return self.accessors[index]
        fmt = TYPES[ct]*width
        if "bufferView" in a:
            rows = self.read_rows(a, fmt, count)
        else:
            rows = [[0]*width for _ in range(count)]
        if "sparse" in a:
            s = a["sparse"]
            n = integer(s["count"], "sparse count", 1)
            it = s["indices"]["componentType"]
            check(n <= count and it in UNSIGNED, "invalid sparse accessor")
            ids = self.read_rows(s["indices"], TYPES[it], n, True)
            patch = self.read_rows(s["values"], fmt, n, True)
            last = -1
            for (j,), v in zip(ids, patch):
                check(last < j < count, "sparse indices must increase within accessor")
                rows[j], last = v, j
        if a.get("normalized"):
            check(ct in (5120, 5121, 5122, 5123), "invalid normalized accessor")
            divisor = {5120:127, 5121:255, 5122:32767, 5123:65535}[ct]
            rows = [[max(-1., x/divisor) for x in row] for row in rows]
        if ct == 5126:
            check(all(math.isfinite(x) for row in rows for x in row), "nonfinite accessor %d" % index)
        self.accessors[index] = rows
        return rows

    def texture(self, index):
        texture = self.get("textures", index)
        image = texture.get("source")
        if image is None:
            image = texture.get("extensions", {}).get("EXT_texture_webp", {}).get("source")
        desc = self.get("images", image)
        if image not in self.images:
            if "bufferView" in desc:
                check("uri" not in desc, "ambiguous image source")
                data = self.view(desc["bufferView"])
                self.remaining -= len(data)
                check(self.remaining >= 0, "image byte limit exceeded")
            else:
                data = self.resource(desc["uri"])
            head = bytes(data[:12])
            if head.startswith(b"\x89PNG\r\n\x1a\n"):
                ext = "png"
            elif head.startswith(b"\xff\xd8\xff"):
                ext = "jpg"
            elif head.startswith(b"RIFF") and head[8:12] == b"WEBP":
                ext = "webp"
            else:
                raise ValueError("unsupported image %d; use PNG or JPEG" % image)
            self.images[image] = ("image_%d.%s" % (image, ext), data)
        return self.images[image][0]

    def material(self, i, mat):
        pbr = mat.get("pbrMetallicRoughness", {})
        ext = mat.get("extensions", {})
        strength = number(ext.get("KHR_materials_emissive_strength", {}).get("emissiveStrength", 1))
        result = {
            "name": label(mat, "material", i),
            "baseColor": vector(pbr.get("baseColorFactor", [1]*4), 4),
            "metallic": number(pbr.get("metallicFactor", 1)),
            "roughness": number(pbr.get("roughnessFactor", 1)),
            "emissive": [v*strength for v in vector(mat.get("emissiveFactor", [0]*3), 3)],
            "alphaMode": mat.get("alphaMode", "OPAQUE"),
            "alphaCutoff": number(mat.get("alphaCutoff", .5)),
            "doubleSided": bool(mat.get("doubleSided", False)),
            "unlit": "KHR_materials_unlit" in ext,
            "normalScale": number(mat.get("normalTexture", {}).get("scale", 1)),
            "occlusionStrength": number(mat.get("occlusionTexture", {}).get("strength", 1)),
        }
        check(result["alphaMode"] in ("OPAQUE", "BLEND", "MASK"), "invalid material alpha mode")
        for prefix in ("baseColor", "normal", "metallicRoughness", "occlusion", "emissive"):
            slot = (pbr if prefix in ("baseColor", "metallicRoughness") else mat).get(prefix+"Texture")
            if slot is None:
                continue
            result[prefix+"Map"] = self.texture(slot["index"])
            transform = slot.get("extensions", {}).get("KHR_texture_transform", {})
            uv = integer(transform.get("texCoord", slot.get("texCoord", 0)), "UV set")
            spec = {"texCoord": uv, "offset": vector(transform.get("offset", [0, 0]), 2),
                    "scale": vector(transform.get("scale", [1, 1]), 2),
                    "rotation": number(transform.get("rotation", 0))}
            result.setdefault("mapUV", {})[prefix] = spec
        return result

    def primitive(self, prim, materials):
        attrs = prim["attributes"]
        if "targets" in prim:
            self.warn("Morph targets ignored; using base mesh")
        check("POSITION" in attrs, "a primitive has no POSITION")
        pos = self.read(attrs["POSITION"], "VEC3")
        count = len(pos)
        out = {"positions": pos}
        if "indices" in prim:
            idx = [row[0] for row in self.read(prim["indices"], "SCALAR", UNSIGNED)]
            check(all(type(j) is int and 0 <= j < count for j in idx), "invalid triangle index")
        else:
            idx = list(range(count))
        mode = prim.get("mode", 4)
        if mode in (5, 6):
            triangles = []
            for j in range(2, len(idx)):
                if mode == 6:
                    a, b = idx[0], idx[j-1]
                elif j % 2:
                    a, b = idx[j-1], idx[j-2]
                else:
                    a, b = idx[j-2], idx[j-1]
                if a != b and a != idx[j] and b != idx[j]:
                    triangles.extend([a, b, idx[j]])
            idx = triangles
        check(mode in (4, 5, 6) and idx and len(idx) % 3 == 0, "expected a triangle list, strip or fan")
        out["indices"] = idx

        def attr(key, shape, types=None):
            rows = self.read(attrs[key], shape, types)
            check(len(rows) == count, "vertex count mismatch for "+key)
            return rows

        if "NORMAL" in attrs:
            out["normals"] = attr("NORMAL", "VEC3")
        else:
            normals = [[0., 0., 0.] for _ in pos]
            for j in range(0, len(idx), 3):
                face = idx[j:j+3]
                a, b, c = (pos[h] for h in face)
                n = cross([x-y for x,y in zip(b,a)], [x-y for x,y in zip(c,a)])
                for h in face:
                    for d in range(3):
                        normals[h][d] += n[d]
            out["normals"] = [unit(n) if dot(n, n) > 1e-30 else [0, 1, 0] for n in normals]
            self.warn("Generated area-weighted normals for primitives without NORMAL")
        if "TANGENT" in attrs:
            out["tangents"] = attr("TANGENT", "VEC4")
        if "COLOR_0" in attrs:
            kind = self.get("accessors", attrs["COLOR_0"])["type"]
            check(kind in ("VEC3", "VEC4"), "bad vertex colors")
            out["colors"] = [c+[1] if len(c) == 3 else c for c in attr("COLOR_0", kind)]
        uvset, spec = 0, None
        if "material" in prim:
            out["material"] = prim["material"]
            mat = item(materials, prim["material"], "material")
            maps = mat.get("mapUV", {})
            if maps:
                spec = next(iter(maps.values()))
                uvset = spec["texCoord"]
                if any(info != spec for info in maps.values()):
                    self.warn("Material %s uses different UVs per map; using first map UVs" % mat["name"])
        uvname = "TEXCOORD_%d" % uvset
        if uvname in attrs:
            uv = attr(uvname, "VEC2")
            if spec:
                x, y = spec["offset"]
                a, b = spec["scale"]
                c, s = math.cos(spec["rotation"]), math.sin(spec["rotation"])
                uv = [[x+c*a*u-s*b*v, y+s*a*u+c*b*v] for u,v in uv]
            out["uv"] = uv
        elif spec:
            self.warn("Textured primitive missing "+uvname)
        sets = sum(1 for key in attrs if key.startswith("JOINTS_"))
        check(sets == sum(1 for key in attrs if key.startswith("WEIGHTS_")), "mismatched skin data")
        if sets:
            joints, weights = [[] for _ in pos], [[] for _ in pos]
            for j in range(sets):
                ids = attr("JOINTS_%d" % j, "VEC4", (5121, 5123))
                amounts = attr("WEIGHTS_%d" % j, "VEC4", (5121, 5123, 5126))
                for h, (joint, weight) in enumerate(zip(ids, amounts)):
                    check(all(type(v) is int for v in joint), "normalized joint indices")
                    check(min(weight) >= 0, "negative skin weight")
                    joints[h].extend(joint)
                    weights[h].extend(weight)
            for j, row in enumerate(weights):
                total = sum(row)
                if total:
                    weights[j] = [v/total for v in row]
                else:
                    weights[j][0] = 1
                    self.warn("Zero weight vertex assigned to its first joint")
            out.update(joints=joints, weights=weights)
        return out

    def nodes(self):
        raw = self.doc.get("nodes", [])
        result = []
        parents = [-1]*len(raw)
        for i, node in enumerate(raw):
            if "matrix" in node:
                check(not any(k in node for k in ("translation", "rotation", "scale")), "matrix AND TRS on node")
                p, q, s = decompose(node["matrix"])
            else:
                p = vector(node.get("translation", [0]*3), 3)
                q = unit(vector(node.get("rotation", [0, 0, 0, 1]), 4))
                s = vector(node.get("scale", [1]*3), 3)
            children = node.get("children", [])
            for child in children:
                self.get("nodes", child)
                check(parents[child] == -1, "a node has multiple parents")
                parents[child] = i
            out = {"name": label(node, "node", i), "children": children,
                   "translation": p, "rotation": q, "scale": s}
            for key in ("mesh", "skin"):
                if key in node:
                    self.get("meshes" if key == "mesh" else "skins", node[key])
                    out[key] = node[key]
            result.append(out)
        roots = [i for i,n in enumerate(parents) if n == -1]
        stack, visited = roots[:], 0
        while stack:
            i = stack.pop()
            stack.extend(result[i]["children"])
            visited += 1
        check(visited == len(raw), "cycle in node hierarchy")
        for node, parent in zip(result, parents):
            node["parent"] = parent
        if self.doc.get("scenes"):
            roots = self.get("scenes", self.doc.get("scene", 0)).get("nodes", [])
            for r in roots:
                self.get("nodes", r)
                check(parents[r] == -1, "scene root must not have a parent")
            check(len(set(roots)) == len(roots), "duplicate scene root")
        return result, roots

    def skin(self, i, skin):
        joints = skin["joints"]
        check(joints and len(set(joints)) == len(joints), "skin requires unique joints")
        for j in joints:
            self.get("nodes", j)
        if "inverseBindMatrices" in skin:
            matrices = self.read(skin["inverseBindMatrices"], "MAT4", (5126,))
            check(len(matrices) >= len(joints), "too few inverse bind matrices")
            matrices = matrices[:len(joints)]
        else:
            matrices = [IDENTITY]*len(joints)
        result = {"name": label(skin, "skin", i), "joints": joints, "inverseBindMatrices": matrices}
        if "skeleton" in skin:
            self.get("nodes", skin["skeleton"])
            result["skeleton"] = skin["skeleton"]
        return result

    def animation(self, i, anim):
        channels, used = [], set()
        duration = 0
        for channel in anim["channels"]:
            target = channel["target"]
            path = target["path"]
            if path == "weights" or "node" not in target:
                self.warn("Skipped animation channels without a node TRS target")
                continue
            check(path in ("rotation", "translation", "scale"), "invalid animation path")
            node = target["node"]
            self.get("nodes", node)
            check((node, path) not in used, "duplicate animation channel")
            used.add((node, path))
            sampler = item(anim["samplers"], channel["sampler"], "animation sampler")
            interp = sampler.get("interpolation", "LINEAR")
            check(interp in ("LINEAR", "CUBICSPLINE", "STEP"), "unknown interpolation")
            times = [x[0] for x in self.read(sampler["input"], "SCALAR", (5126,))]
            check(times[0] >= 0 and all(b > a for a,b in zip(times, times[1:])), "bad animation key times")
            values = self.read(sampler["output"], "VEC4" if path == "rotation" else "VEC3")
            check(len(values) == len(times)*(3 if interp == "CUBICSPLINE" else 1), "animation key count mismatch")
            if path == "rotation":
                values = [unit(v) if interp != "CUBICSPLINE" or j % 3 == 1 else v
                          for j,v in enumerate(values)]
            duration = max(duration, times[-1])
            channels.append({"node": node, "path": path, "times": times, "values": values, "interpolation": interp})
        return {"name": label(anim, "animation", i), "channels": channels, "duration": duration}

    def manifest(self):
        nodes, roots = self.nodes()
        materials = [self.material(i, m) for i,m in enumerate(self.doc.get("materials", []))]
        meshes = []
        for i, mesh in enumerate(self.doc.get("meshes", [])):
            primitives = []
            for p in mesh["primitives"]:
                if p.get("mode", 4) in (0, 1, 2, 3):
                    self.warn("Skipped point and line primitives")
                    continue
                primitives.append(self.primitive(p, materials))
            meshes.append({"name": label(mesh, "mesh", i), "primitives": primitives})
        skins = [self.skin(i, s) for i,s in enumerate(self.doc.get("skins", []))]
        for node in nodes:
            if "skin" in node and "mesh" in node:
                count = len(skins[node["skin"]]["joints"])
                for p in meshes[node["mesh"]]["primitives"]:
                    check("joints" in p and all(max(row) < count for row in p["joints"]),
                          "missing skin weights or invalid joint index on "+node["name"])
        clips = [self.animation(i, a) for i,a in enumerate(self.doc.get("animations", []))]
        return {"version": 1, "roots": roots, "nodes": nodes, "materials": materials,
                "meshes": meshes, "skins": skins, "animations": clips, "warnings": self.warnings}

    def save(self, folder):
        manifest = self.manifest()
        folder = Path(folder)
        folder.mkdir(parents=True, exist_ok=True)
        check(folder.is_dir() and not folder.is_symlink(), "choose a real output directory")
        created = []
        try:
            for name, data in self.images.values():
                path = folder/name
                with path.open("xb") as out:
                    created.append(path)
                    out.write(data)
            path = folder/"asset.json"
            with path.open("x", encoding="utf-8") as out:
                created.append(path)
                json.dump(manifest, out, separators=(",", ":"), allow_nan=False)
                out.write("\n")
        except BaseException:
            for path in reversed(created):
                path.unlink(missing_ok=True)
            raise
        return manifest


def main():
    if len(sys.argv) != 3:
        raise SystemExit("usage: python3 tools/sw_import.py SOURCE OUTPUT_DIR")
    try:
        result = Importer(sys.argv[1]).save(sys.argv[2])
    except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError, OverflowError,
            RecursionError, struct.error, binascii.Error) as err:
        raise SystemExit("glTF import failed: %s" % str(err)[:500]) from None
    print("Imported %d mesh(es), %d node(s), %d skin(s), %d animation(s)" %
          tuple(len(result[key]) for key in ("meshes", "nodes", "skins", "animations")))
    for warning in result["warnings"]:
        print("warning: "+warning, file=sys.stderr)


if __name__ == "__main__":
    main()
