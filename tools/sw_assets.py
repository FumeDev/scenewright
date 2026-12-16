"""SceneWright asset manager, stdlib Python 3.9+."""

import argparse, hashlib, json, math, os, re, shutil, subprocess, sys, tempfile, time, urllib.parse, urllib.request, zipfile
from pathlib import Path
import gzip

cache = Path(
    os.environ.get("SW_ASSET_CACHE", Path.home() / ".cache" / "scenewright" / "assets")
)
library = (
    Path(os.environ["SW_ASSET_LIBRARY"]) if os.environ.get("SW_ASSET_LIBRARY") else None
)
offline = os.environ.get("SW_ASSET_OFFLINE") == "1"
ph = "https://api.polyhaven.com/"
limit = 512 * 1024**2


def read(p):
    return json.loads(p.read_text(encoding="utf8"))


def save(p, v):
    p.parent.mkdir(exist_ok=True, parents=True)
    text = (
        json.dumps(v, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n"
    )
    with tempfile.NamedTemporaryFile(
        "w", dir=p.parent, delete=False, encoding="utf8"
    ) as f:
        f.write(text)
    os.replace(f.name, p)


def name(v):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,180}", v):
        raise ValueError("Invalid asset id")
    return v


def sha(p):
    h = hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda: f.read(1024**2), b""):
            h.update(b)
    return h.hexdigest()


def safe(root, v):
    p = (root / v).resolve()
    if not p.is_relative_to(root.resolve()) or p == root.resolve():
        raise ValueError("Unsafe relative path")
    return p


class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.startswith("https://"):
            raise ValueError("HTTPS redirects required")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url, md5=None, ttl=None, token=None):
    if not url.startswith("https://"):
        raise ValueError("Expected HTTPS")
    p = cache / "files" / hashlib.sha256(url.encode()).hexdigest()
    if (
        not token
        and p.is_file()
        and (offline or ttl is None or time.time() - p.stat().st_mtime < ttl)
    ):
        if not md5 or hashlib.md5(p.read_bytes()).hexdigest() == md5:
            return p
    if offline:
        raise ValueError("Not cached. List installed assets with sw assets search")
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "SceneWright/0.0.5 (https://github.com/FumeDev/scenewright)"
        },
    )
    if token:
        req.add_unredirected_header("Authorization", "Bearer " + token)
    p.parent.mkdir(exist_ok=True, parents=True)
    tmp = None
    try:
        with (
            urllib.request.build_opener(Redirect).open(req, timeout=75) as r,
            tempfile.NamedTemporaryFile(dir=p.parent, delete=False) as f,
        ):
            tmp = Path(f.name)
            h = hashlib.md5()
            while True:
                b = r.read(1024**2)
                if not b:
                    break
                if f.tell() + len(b) > limit:
                    raise ValueError("File exceeds 512 MiB")
                h.update(b)
                f.write(b)
            if not f.tell() or md5 and h.hexdigest() != md5:
                raise ValueError("Empty or mismatched download")
        os.replace(tmp, p)
        return p
    finally:
        if tmp:
            tmp.unlink(missing_ok=True)


def api(url):
    return read(fetch(url, ttl=86400))


def entry(provider, key, kind, title, source, author, license, preview="", tags=()):
    return dict(
        id=provider + ":" + name(key),
        kind=kind,
        title=title,
        source=source,
        author=author,
        license=license,
        preview=preview,
        tags=list(tags),
    )


def poly(kind):
    for t, k in (
        ("textures", "material"),
        ("hdris", "environment"),
        ("models", "model"),
    ):
        if kind and kind != k:
            continue
        for key, d in api(ph + "assets?t=" + t).items():
            yield entry(
                "polyhaven",
                key,
                k,
                d["name"],
                "https://polyhaven.com/a/" + key,
                ", ".join(d["authors"]),
                "CC0-1.0",
                "https://cdn.polyhaven.com/asset_img/thumbs/" + key + ".png?width=256",
                (d.get("tags") or []) + (d.get("categories") or []),
            )


def ambient(query):
    d = api(
        "https://ambientcg.com/api/v2/full_json?"
        + urllib.parse.urlencode(
            dict(type="Material", q=query, include="downloadData,previewData", limit=50)
        )
    )
    for v in d["foundAssets"]:
        key = v["assetId"]
        if v.get("downloadFolders"):
            yield entry(
                "ambientcg",
                key,
                "material",
                v.get("displayName") or key,
                "https://ambientcg.com/a/" + key,
                "ambientCG",
                "CC0-1.0",
                v.get("previewImage", {}).get("256-PNG", ""),
                v.get("tags") or [],
            )


def sketch(query):
    for m in api(
        "https://api.sketchfab.com/v3/search?type=models&downloadable=true&q="
        + urllib.parse.quote(query)
    )["results"]:
        yield entry(
            "sketchfab",
            m["uid"],
            "model",
            m["name"],
            m["viewerUrl"],
            m["user"]["displayName"],
            (m.get("license") or {}).get("url")
            or (m.get("license") or {}).get("label", "unknown"),
            m["thumbnails"]["images"][0]["url"],
        )


def objects(shard):
    index = Path(os.environ.get("SW_OBJAVERSE_INDEX", cache / "objaverse.json"))
    if index.is_file():
        data = read(index)
    else:
        if "SW_OBJAVERSE_INDEX" in os.environ:
            raise ValueError("Missing local Objaverse index")
        if not re.fullmatch(r"\d{3}-\d{3}", shard):
            raise ValueError("Use a shard such as 000-001")
        src = fetch(
            "https://huggingface.co/datasets/allenai/objaverse/resolve/main/metadata/"
            + shard
            + ".json.gz"
        )
        with gzip.open(src, "rb") as f:
            data = json.loads(f.read(128 * 1024**2))
    for uid, m in data.items():
        if m.get("isAgeRestricted") or not m.get("isDownloadable", True):
            continue
        lic = m.get("license") or "unknown"
        item = entry(
            "objaverse",
            uid,
            "model",
            m["name"],
            m.get("url") or m.get("viewerUrl") or "https://sketchfab.com/models/" + uid,
            m.get("user", {}).get("displayName", m.get("author", "unknown")),
            lic.get("url") if isinstance(lic, dict) else lic,
            preview=next(
                (
                    v["url"]
                    for v in m.get("thumbnails", {}).get("images", [])
                    if v.get("url", "").startswith("https://")
                ),
                "",
            ),
            tags=[
                a.get("name", "") if isinstance(a, dict) else a
                for a in m.get("tags", [])
            ],
        )
        yield dict(item, path=m.get("path", f"glbs/{shard}/{uid}.glb"))


def local():
    for root in [x for x in (library or Path("assets"), cache / "ready") if x]:
        for p in sorted(root.glob("*/receipt.json")):
            if p.is_symlink() or p.parent.is_symlink():
                continue
            item = read(p)
            item.pop("files", None)
            yield dict(item, folder=str(p.parent.resolve()))


def find(args):
    q = " ".join(args.query)
    items = list(local())
    if args.provider == "polyhaven":
        items += list(poly(args.kind))
    if args.provider == "ambientcg":
        items += list(ambient(q))
    if args.provider == "sketchfab":
        items += list(sketch(q))
    if args.provider == "objaverse":
        items += list(objects(args.shard))
    result = {}
    words = set(re.findall(r"\w+", q.lower()))
    for i in items:
        if args.license and str(i["license"]).lower() != args.license.lower():
            continue
        if args.kind and args.kind != i["kind"]:
            continue
        if args.provider != "local" and not i["id"].startswith(args.provider + ":"):
            continue
        title = " ".join([i["title"], i["id"], i["kind"]]).lower().replace("_", " ")
        meta = title + " " + " ".join(i["tags"]).lower()
        score = sum(4 if w in title else 1 if w in meta else 0 for w in words)
        if words and not score and args.provider not in ("sketchfab", "ambientcg"):
            continue
        if i["id"] not in result:
            result[i["id"]] = (score, i)
    return [v[1] for v in sorted(result.values(), key=lambda v: -v[0])][: args.top]


def resolve(s):
    p = cache / "results.json"
    if s.isdecimal():
        if not p.exists() or not 1 <= int(s) <= len(read(p)):
            raise ValueError("Search before selecting a number")
        return read(p)[int(s) - 1]
    if Path(s).is_file():
        return None
    for x in local():
        if x["id"] == s:
            return x
    provider, _, key = s.partition(":")
    if p.exists():
        for i in read(p):
            if i["id"] == s:
                return i
    if provider in ("polyhaven", "ambientcg"):
        for x in poly(None) if provider == "polyhaven" else ambient(key):
            if x["id"] == s:
                return x
    raise ValueError("No such asset. Try sw assets search")


def unpack(archive, dst):
    with zipfile.ZipFile(archive) as z:
        if sum(f.file_size for f in z.infolist()) > limit:
            raise ValueError("Archive exceeds 512 MiB")
        for f in z.infolist():
            if f.is_dir():
                continue
            p = safe(dst, f.filename)
            if p.suffix.lower() not in (
                ".bin",
                ".glb",
                ".gltf",
                ".png",
                ".jpg",
                ".jpeg",
                ".webp",
                ".txt",
            ):
                continue
            p.parent.mkdir(exist_ok=True, parents=True)
            with z.open(f) as src, p.open("xb") as out:
                shutil.copyfileobj(src, out)


def model(src, dst):
    if src.suffix.lower() in (".fbx", ".obj", ".dae", ".bvh"):
        script = """import bpy,sys
bpy.ops.wm.read_factory_settings(use_empty=True)
src,out=sys.argv[-2:]
{'.fbx':bpy.ops.import_scene.fbx,'.obj':bpy.ops.wm.obj_import,'.dae':bpy.ops.wm.collada_import,'.bvh':bpy.ops.import_anim.bvh}[src[-4:].lower()](filepath=src)
bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',export_animations=True)
"""
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "converted.glb"
            subprocess.run(
                [
                    "blender",
                    "--background",
                    "--factory-startup",
                    "--disable-autoexec",
                    "--python-exit-code",
                    "1",
                    "--python-expr",
                    script,
                    "--",
                    str(src.resolve()),
                    str(out),
                ],
                check=True,
                stdout=sys.stderr,
            )
            return model(out, dst)
    if src.suffix.lower() not in (".glb", ".gltf"):
        raise ValueError("Expected glTF/GLB or FBX, OBJ, DAE or BVH via Blender")
    if "IMPORT_CODE" in globals():
        command = [sys.executable, "-I", "-c", IMPORT_CODE]
    else:
        command = [sys.executable, "-I", str(Path(__file__).with_name("sw_import.py"))]
    subprocess.run(command + [str(src), str(dst)], check=True, stdout=sys.stderr)
    return read(dst / "asset.json")


def choose(row, k, formats):
    return next((row[k][fmt] for fmt in formats if fmt in row.get(k, {})), None)


def copyfile(spec, dst):
    dst.parent.mkdir(exist_ok=True, parents=True)
    shutil.copyfile(fetch(spec["url"], spec.get("md5")), dst)
    return dst


def acquire(item, k, dst, temp):
    temp.mkdir(parents=True, exist_ok=True)
    provider, key = item["id"].split(":", 1)
    name(key)
    kind = item["kind"]
    if provider == "polyhaven":
        data = api(ph + "files/" + key)
        if kind == "material":
            maps = {}
            for field, variants in (
                ("color", ["Diffuse", "col_1", "col_2"]),
                ("normal", ["nor_gl"]),
                ("arm", ["arm"]),
                ("roughness", ["Rough"]),
                ("height", ["Displacement"]),
                ("ao", ["AO"]),
                ("metal", ["Metal"]),
            ):
                if "arm" in maps and field in ("roughness", "ao", "metal"):
                    continue
                for tag in variants:
                    f = choose(data.get(tag, {}), k, ["jpg", "png"])
                    if f:
                        maps[field] = copyfile(
                            f, dst / (field + Path(f["url"]).suffix)
                        ).name
                        break
            if not maps.get("color"):
                raise ValueError("No supported diffuse texture at " + k)
            return dict(version=1, kind=kind, maps=maps)
        if kind == "environment":
            f = choose(data["hdri"], k, ["hdr"])
            if not f:
                raise ValueError("No Radiance HDR at " + k)
            return dict(version=1, kind=kind, image=copyfile(f, dst / "light.hdr").name)
        f = choose(data.get("gltf", {}), k, ["gltf", "glb"])
        if not f:
            raise ValueError("No glTF model at " + k)
        for rel, file in f.get("include", {}).items():
            copyfile(file, safe(temp, rel))
        return model(copyfile(f, temp / Path(f["url"]).name), dst)
    if provider == "ambientcg":
        unpack(
            fetch(
                "https://ambientcg.com/get?file=" + key + "_" + k.upper() + "-JPG.zip"
            ),
            temp,
        )
        names = {
            "Color": "color",
            "NormalGL": "normal",
            "Roughness": "roughness",
            "Metalness": "metal",
            "AmbientOcclusion": "ao",
            "Displacement": "height",
        }
        maps = {}
        for f in temp.rglob("*"):
            tag = f.stem.split("_")[-1]
            if tag in names and f.suffix.lower() in (".jpg", ".png"):
                maps[names[tag]] = shutil.copyfile(
                    f, dst / (names[tag] + f.suffix)
                ).name
        if not maps.get("color"):
            raise ValueError("No base color in ambientCG archive")
        return dict(version=1, kind="material", maps=maps)
    if provider in ("sketchfab", "objaverse"):
        if item["license"] in ("unknown", None, ""):
            raise ValueError("No license. Select a licensed model.")
        if provider == "objaverse":
            path = item["path"]
            if not re.fullmatch(r"glbs/[\w-]+/[\w-]+\.glb", path):
                raise ValueError("Invalid Objaverse object path")
            return model(
                copyfile(
                    {
                        "url": "https://huggingface.co/datasets/allenai/objaverse/resolve/main/"
                        + path
                    },
                    temp / "model.glb",
                ),
                dst,
            )
        auth = os.environ.get("SKETCHFAB_ACCESS_TOKEN")
        if not auth:
            raise ValueError(
                "Set SKETCHFAB_ACCESS_TOKEN with your Sketchfab OAuth grant"
            )
        link = read(
            fetch(
                "https://api.sketchfab.com/v3/models/" + key + "/download", token=auth
            )
        )
        unpack(fetch(link["gltf"]["url"]), temp)
        return model(next(temp.rglob("*.gltf")), dst)
    raise ValueError("Unsupported provider")


def files(dst):
    return {
        p.relative_to(dst).as_posix(): sha(p)
        for p in sorted(dst.rglob("*"))
        if p.is_file() and p != dst / "receipt.json"
    }


def verify(dst, licensed=False):
    if any(p.is_symlink() for p in dst.rglob("*")):
        raise ValueError("Symlinks not supported in asset packages")
    r = read(dst / "receipt.json")
    if files(dst) != r["files"] or "asset.json" not in r["files"]:
        raise ValueError("Content changed in " + str(dst))
    if licensed and any(
        str(r.get(key) or "").strip().casefold() in ("unknown", "")
        for key in ("license", "source", "author")
    ):
        raise ValueError("Missing provenance in " + str(dst))
    data = read(dst / "asset.json")
    if data.get("version") != 1:
        raise ValueError("Unsupported manifest")
    for rel in (
        list(data.get("maps", {}).values())
        + ([data["image"]] if "image" in data else [])
        + [
            v
            for mat in data.get("materials", [])
            for k, v in mat.items()
            if k.endswith("Map") and v
        ]
    ):
        if not safe(dst, rel).is_file():
            raise ValueError("Missing texture " + rel)
    if "nodes" in data:
        for n in data["nodes"]:
            if n.get("mesh") is None:
                continue
            for p in data["meshes"][n["mesh"]]["primitives"]:
                if (
                    not p["positions"]
                    or len(p["indices"]) % 3
                    or any(j < 0 or j >= len(p["positions"]) for j in p["indices"])
                ):
                    raise ValueError("Invalid mesh indices")
                for w in p.get("weights", []):
                    if abs(sum(w) - 1) > 0.002:
                        raise ValueError("Unnormalized weights")
                if n.get("skin") is not None:
                    sk = data["skins"][n["skin"]]
                    if any(
                        j < 0 or j >= len(sk["joints"])
                        for ids in p.get("joints", [])
                        for j in ids
                    ):
                        raise ValueError("Bad joint reference")
    return r


def package(a):
    src = Path(a.asset)
    item = resolve(a.asset)
    if (
        item
        and item.get("folder")
        and a.size is not None
        and a.size != item.get("size")
        and (offline or item["id"].startswith("local:"))
    ):
        raise ValueError(
            "Requested size unavailable in the local package. Omit --size to preserve the available maps."
        )
    if item is None:
        key = name(re.sub(r"[^A-Za-z0-9_-]", "_", src.stem))
        kind = (
            "environment"
            if src.suffix.lower() == ".hdr"
            else "material"
            if src.suffix.lower() in (".jpg", ".jpeg", ".webp", ".png")
            else "model"
        )
        item = entry(
            "local",
            key,
            kind,
            a.title or key,
            a.source or src.name,
            a.author or "unknown",
            a.license or "unknown",
            tags=a.tags.split(),
        )
    if item["id"].startswith("sketchfab:") and not item.get("folder"):
        uid = name(item["id"].split(":")[1])
        details = api("https://api.sketchfab.com/v3/models/" + uid)
        license = details.get("license") or {}
        item["license"] = license.get("url") or license.get("label", "unknown")
        item["requirements"] = license.get("requirements", "")
        if not details.get("isDownloadable"):
            raise ValueError("Model is no longer downloadable")
    if item["id"].split(":")[0] in ("sketchfab", "objaverse") and not a.accept_license:
        raise ValueError(
            "Review "
            + str(item["license"])
            + " for "
            + item["source"]
            + " and pass --accept-license if permitted. Keep author credit."
        )
    if not math.isfinite(a.height) or a.height < 0:
        raise ValueError("Use a positive height in metres")
    dst = Path(a.out or "assets/" + item["id"].split(":")[-1])
    if dst.exists():
        raise ValueError("Destination exists, choose a new --out")
    dst.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=dst.parent) as tmp:
        root = Path(tmp)
        staged = root / "result"
        staged.mkdir()
        if item.get("folder") and (a.size is None or a.size == item.get("size")):
            p = Path(item.pop("folder"))
            if p.parent.resolve() not in [
                d.resolve() for d in (library or Path("assets"), cache / "ready") if d
            ]:
                raise ValueError("Stale catalog path")
            verify(p)
            shutil.copytree(p, staged, dirs_exist_ok=True)
            data = read(staged / "asset.json")
        elif item["id"].startswith("local:"):
            if item["kind"] == "model":
                data = model(src, staged)
            elif item["kind"] == "material":
                data = dict(
                    version=1,
                    kind="material",
                    maps={
                        "color": shutil.copyfile(
                            src, staged / ("color" + src.suffix)
                        ).name
                    },
                )
            else:
                data = dict(
                    version=1,
                    kind="environment",
                    image=shutil.copyfile(src, staged / "light.hdr").name,
                )
        else:
            item.pop("folder", None)
            item["size"] = a.size or "1k"
            data = acquire(item, item["size"], staged, root / "source")
        data["kind"] = item["kind"]
        if a.height:
            data["height"] = a.height
        if a.rig and not data.get("skins"):
            if not a.auto:
                raise ValueError(
                    "No imported skeleton. Use --auto with an upright T-pose mesh."
                )
            autorig(data)
        if a.title:
            item["title"] = a.title
        if a.tags:
            item["tags"] = sorted(set(item["tags"] + a.tags.split()))
        if "nodes" in data:
            item.update(
                skins=len(data["skins"]),
                clips=[x["name"] for x in data["animations"]],
                vertices=sum(
                    len(p["positions"]) for m in data["meshes"] for p in m["primitives"]
                ),
            )
        if a.preview:
            shutil.copyfile(a.preview, staged / "preview.png")
        elif not (staged / "preview.png").exists() and data["kind"] == "material":
            item["localPreview"] = data["maps"]["color"]
        save(staged / "asset.json", data)
        item["files"] = files(staged)
        save(staged / "receipt.json", item)
        verify(staged)
        staged.rename(dst)
    print(
        dst / "asset.json",
        item["id"],
        item["license"],
        item["author"],
        item.get("clips", ""),
    )
    for w in data.get("warnings", []):
        print("warning", w, file=sys.stderr)


def preview(args):
    items = read(cache / "results.json")[: args.top]
    out = Path(args.out or "assets-preview.jpg").resolve()
    if out.exists():
        raise ValueError("Output exists")
    with tempfile.TemporaryDirectory() as temp:
        paths = []
        for i, x in enumerate(items):
            p = Path(x["folder"]) if "folder" in x else None
            if p and (p / "preview.png").exists():
                img = p / "preview.png"
            elif p and x.get("localPreview"):
                img = safe(p, x["localPreview"])
            elif p and x["kind"] == "environment":
                img = safe(p, read(p / "asset.json")["image"])
            elif x["preview"] and not offline:
                img = fetch(x["preview"])
            else:
                continue
            paths.append((i, img))
        if not paths:
            raise ValueError(
                "No preview images, supply --preview when importing a local model"
            )
        cmd = [
            "magick",
            "montage",
            "-background",
            "#14181e",
            "-fill",
            "white",
            "-font",
            "Arial",
            "-pointsize",
            "13",
        ]
        if sys.platform != "darwin":
            cmd[-3] = "DejaVu-Sans"
        for i, img in paths:
            cmd += [
                "-label",
                str(i + 1)
                + "  "
                + re.sub("[^a-zA-Z0-9 _.-]", "", items[i]["title"])[:27],
                str(img.resolve()),
            ]
        subprocess.run(
            cmd
            + [
                "-tile",
                str(min(len(paths), 4)) + "x",
                "-geometry",
                "236x176+6+8",
                str(out),
            ],
            check=True,
        )
    print(out)


def binding(a):
    out = Path(a.out)
    if out.exists():
        raise ValueError("Choose a new output script")

    def package_path(v):
        path = Path(v)
        if not path.exists():
            path = Path("assets") / v
        if path.name == "asset.json":
            path = path.parent
        return path

    target = package_path(a.to)
    source = package_path(a.asset)
    if Path(a.asset).is_file() and Path(a.asset).name != "asset.json":
        source = Path("assets") / name(Path(a.asset).stem)
        package(
            argparse.Namespace(
                asset=a.asset,
                out=str(source),
                size=None,
                height=0,
                rig=False,
                title=None,
                source=None,
                author=None,
                license=None,
                tags="",
                accept_license=False,
                preview=None,
            )
        )
    for p in (source, target):
        verify(p)
    if not read(source / "asset.json").get("animations"):
        raise ValueError("The source needs an animation")
    if not read(target / "asset.json").get("skins"):
        raise ValueError("The target needs a skin")

    def path(p):
        return json.dumps(Path(os.path.relpath(p, out.parent)).as_posix())

    text = """import {assets} from "scenewright/assets";
import {retarget} from "scenewright/retarget";
const source=assets.motion(SOURCE_DIR);
const target=assets.motion(TARGET_DIR);
const transfer=retarget(source,target,{matchDirections:true});
export const pose=(t:number)=>transfer(source.pose(t,{clip:0,loop:true}));
export const study=(t:number)=>({matched:transfer.matches.size,nodes:pose(t).world.length});
export const performer=assets.character(TARGET_DIR,"performer",{pose});
"""
    out.parent.mkdir(exist_ok=True, parents=True)
    with out.open("x") as f:
        f.write(
            text.replace("SOURCE_DIR", path(source)).replace("TARGET_DIR", path(target))
        )
    print(out)


def main():
    parser = argparse.ArgumentParser(prog="sw assets")
    cmds = parser.add_subparsers(dest="cmd", required=True)
    p = cmds.add_parser("search", help="Find installed assets or query a provider")
    p.add_argument("query", nargs="*")
    p.add_argument(
        "--provider",
        choices=["local", "polyhaven", "ambientcg", "sketchfab", "objaverse"],
        default="local",
    )
    p.add_argument("--kind", choices=["model", "environment", "material"])
    p.add_argument(
        "--shard", default="000-000", help="Objaverse metadata shard, e.g. 000-001"
    )
    p.add_argument("--license", help="Exact license label, e.g. cc0 for Objaverse")
    p.add_argument("--json", action="store_true")
    p.add_argument("--top", type=int, default=30)
    p = cmds.add_parser(
        "preview", help="Contact sheet from the last search via ImageMagick"
    )
    p.add_argument("--top", type=int, default=12)
    p.add_argument("-o", "--out")
    for cmd in ("import", "rig"):
        p = cmds.add_parser(
            cmd,
            help="Create portable package from search result, provider:id or local file",
        )
        p.add_argument("asset")
        p.add_argument("-o", "--out")
        p.add_argument("--height", type=float, default=0)
        p.add_argument("--size", choices=["1k", "2k", "4k", "8k"])
        p.add_argument("--title")
        p.add_argument("--source")
        p.add_argument("--author")
        p.add_argument("--license")
        p.add_argument("--tags", default="")
        p.add_argument("--preview")
        p.add_argument("--accept-license", action="store_true")
        p.add_argument("--auto", action="store_true")
        p.set_defaults(rig=cmd == "rig")
    p = cmds.add_parser(
        "verify", help="Check hashes, texture files, mesh indices and rig weights"
    )
    p.add_argument("root", nargs="?", default="assets")
    p.add_argument("--licenses", action="store_true")
    p.add_argument("--materials", action="store_true")
    p.add_argument("--geometry", action="store_true")
    p = cmds.add_parser(
        "retarget", help="Write an editable animation binding for a character package"
    )
    p.add_argument("asset")
    p.add_argument("--to", required=True)
    p.add_argument("-o", "--out", default="motion.ts")
    a = parser.parse_args()
    if a.cmd == "search":
        items = find(a)
        save(cache / "results.json", items)
        if a.json:
            print(json.dumps(items))
            return
        for i, v in enumerate(items):
            print(
                i + 1,
                v["id"],
                v["kind"],
                v["title"],
                "|",
                v["license"],
                "|",
                v["author"],
                "|",
                v["source"],
                "rigged" if v.get("skins") else "",
            )
        if not items:
            print(
                "No matches in this catalog. Try --provider polyhaven or set SW_ASSET_LIBRARY."
            )
    elif a.cmd == "preview":
        preview(a)
    elif a.cmd == "verify":
        root = Path(a.root)
        receipts = sorted(root.rglob("receipt.json"))
        if not receipts:
            raise ValueError("No receipts in " + str(root))
        for r in receipts:
            v = verify(r.parent, a.licenses)
            print("OK", v["id"], v["license"], v["author"], v["source"])
    elif a.cmd == "retarget":
        binding(a)
    else:
        package(a)


if __name__ == "__main__":
    if "IMPORT_CODE" not in globals():
        from sw_autorig import autorig
    try:
        main()
    except (
        OSError,
        ValueError,
        RuntimeError,
        KeyError,
        subprocess.CalledProcessError,
        zipfile.BadZipFile,
    ) as e:
        sys.exit("sw assets: " + str(e))
