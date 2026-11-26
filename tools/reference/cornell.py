"""Compare Scenewright's path tracer with Mitsuba 3 on a Cornell-style box.

Both renderers get the same scene: matte walls (white, red, green), a box light in the ceiling,
a turned matte block, a glass ball (index 1.5) and a perfect mirror ball. Each renders 256x256
linear RGB with many samples; the script prints how far apart the two pictures are.

    .venv-ref/bin/python tools/reference/cornell.py            (from the project root)
"""
import subprocess, sys, time
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "out" / "ref"
OUT.mkdir(parents=True, exist_ok=True)
SIZE = 256
BOUNCES = 16
WHITE, RED, GREEN = (0.73, 0.73, 0.73), (0.63, 0.065, 0.05), (0.14, 0.45, 0.091)
LIGHT = 12.0
VARIANTS = {
    # name: (extra objects for scenewright, extra shapes for mitsuba)
    "matte": ("", {}),
    "glass-mirror": (
        """shape(sphereMesh(0.35, 160), { id: "glass", position: [0.42, 0.35, 0.3], material: "glass", color: lin(1, 1, 1), ior: 1.5, roughness: 0 }),
    shape(sphereMesh(0.25, 160), { id: "mirror", position: [-0.5, 0.25, 0.45], material: "metal", color: lin(1, 1, 1), roughness: 0 }),""",
        {
            "glass": {"type": "sphere", "center": [0.42, 0.35, 0.3], "radius": 0.35, "bsdf": {"type": "dielectric", "int_ior": 1.5, "ext_ior": 1.0}},
            "mirror": {"type": "sphere", "center": [-0.5, 0.25, 0.45], "radius": 0.25, "bsdf": {"type": "conductor", "material": "none"}},
        },
    ),
}


def scenewright(name, extra, samples):
    script = OUT / f"cornell-{name}.ts"
    script.write_text(f"""// Written by tools/reference/cornell.py — the Scenewright side of the comparison.
import {{ box, key, orbit, shape, sphereMesh, stage, video }} from "scenewright/std";
const lin = (r: number, g: number, b: number) => key([0, [r, g, b]]);   // linear colors
const matte = (c: [number, number, number]) => ({{ color: lin(...c), ior: 1 }});
const WHITE: [number, number, number] = [{WHITE[0]}, {WHITE[1]}, {WHITE[2]}];
export default video({{ size: [{SIZE}, {SIZE}], fps: 30, duration: 1 }}, () =>
  stage([
    box({{ id: "floor", size: [2, 0.1, 2], position: [0, -0.05, 0], ...matte(WHITE) }}),
    box({{ id: "ceiling", size: [2, 0.1, 2], position: [0, 2.05, 0], ...matte(WHITE) }}),
    box({{ id: "back", size: [2, 2, 0.1], position: [0, 1, -1.05], ...matte(WHITE) }}),
    box({{ id: "left", size: [0.1, 2, 2], position: [-1.05, 1, 0], ...matte([{RED[0]}, {RED[1]}, {RED[2]}]) }}),
    box({{ id: "right", size: [0.1, 2, 2], position: [1.05, 1, 0], ...matte([{GREEN[0]}, {GREEN[1]}, {GREEN[2]}]) }}),
    box({{ id: "light", size: [0.6, 0.02, 0.6], position: [0, 1.98, 0], color: lin(0, 0, 0), ior: 1, emissive: [{LIGHT}, {LIGHT}, {LIGHT}] }}),
    box({{ id: "block", size: [0.6, 1.2, 0.6], position: [-0.35, 0.6, -0.3], rotate: [0, 18, 0], ...matte(WHITE) }}),
    {extra}
  ], {{
    render: "pathtrace", samples: {samples}, bounces: {BOUNCES}, denoise: false, tonemap: false, clamp: 0, ground: false, glow: false,
    lighting: "sunset", sun: {{ intensity: 0 }}, ambient: {{ sky: [0, 0, 0], ground: [0, 0, 0] }},
    camera: orbit({{ target: [0, 1, 0], azimuth: 0, elevation: 0, distance: 3.6, fov: 40 }}),
  }}));
""")
    pfm = OUT / f"cornell-{name}-scenewright.pfm"
    t = time.time()
    subprocess.run([str(ROOT / "target/release/sw"), "frame", str(script), "--frame", "0", "-o", str(pfm)], check=True, capture_output=True)
    seconds = time.time() - t
    raw = pfm.read_bytes()
    header_end = 0
    for _ in range(3):
        header_end = raw.index(b"\n", header_end) + 1
    img = np.frombuffer(raw[header_end:], dtype="<f4").reshape(SIZE, SIZE, 3)[::-1]
    return img.astype(np.float64), seconds


def mitsuba(name, extra, samples):
    import mitsuba as mi
    mi.set_variant("scalar_rgb")
    T = mi.ScalarTransform4f

    def cube(center, size, color=None, turn=0.0, emit=None):
        to_world = T().translate(center) @ T().rotate([0, 1, 0], turn) @ T().scale([size[0] / 2, size[1] / 2, size[2] / 2])
        d = {"type": "cube", "to_world": to_world, "bsdf": {"type": "diffuse", "reflectance": {"type": "rgb", "value": list(color or (0, 0, 0))}}}
        if emit:
            d["emitter"] = {"type": "area", "radiance": {"type": "rgb", "value": emit}}
        return d

    scene = {
        "type": "scene",
        "integrator": {"type": "path", "max_depth": BOUNCES + 1},
        "sensor": {
            "type": "perspective", "fov": 40, "fov_axis": "y",
            "to_world": T().look_at(origin=[0, 1, 3.6], target=[0, 1, 0], up=[0, 1, 0]),
            "film": {"type": "hdrfilm", "width": SIZE, "height": SIZE, "rfilter": {"type": "box"}, "pixel_format": "rgb"},
            "sampler": {"type": "independent", "sample_count": samples},
        },
        "floor": cube([0, -0.05, 0], [2, 0.1, 2], WHITE),
        "ceiling": cube([0, 2.05, 0], [2, 0.1, 2], WHITE),
        "back": cube([0, 1, -1.05], [2, 2, 0.1], WHITE),
        "left": cube([-1.05, 1, 0], [0.1, 2, 2], RED),
        "right": cube([1.05, 1, 0], [0.1, 2, 2], GREEN),
        "light": cube([0, 1.98, 0], [0.6, 0.02, 0.6], emit=LIGHT),
        "block": cube([-0.35, 0.6, -0.3], [0.6, 1.2, 0.6], WHITE, turn=18),
        **extra,
    }
    t = time.time()
    img = np.array(mi.render(mi.load_dict(scene)), dtype=np.float64)
    return img, time.time() - t


def save_png(path, img):
    srgb = np.where(img <= 0.0031308, img * 12.92, 1.055 * np.power(np.clip(img, 0, None), 1 / 2.4) - 0.055)
    data = (np.clip(srgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    # A minimal PNG writer, so this script needs nothing but numpy.
    import struct, zlib
    h, w, _ = data.shape
    rows = b"".join(b"\x00" + data[y].tobytes() for y in range(h))
    def chunk(tag, body):
        return struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body) & 0xFFFFFFFF)
    Path(path).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


def blur(img, k=4):
    """Average over k x k blocks: removes most sampling noise, keeps real differences."""
    h, w, c = img.shape
    return img[: h // k * k, : w // k * k].reshape(h // k, k, w // k, k, c).mean(axis=(1, 3))


def main():
    sw_samples = int(sys.argv[1]) if len(sys.argv) > 1 else 16384
    mi_samples = int(sys.argv[2]) if len(sys.argv) > 2 else 2048
    print(f"{SIZE}x{SIZE}, up to {BOUNCES} bounces; Scenewright {sw_samples} samples per pixel, Mitsuba {mi_samples}")
    print(f"{'scene':<14} {'mean (R, G, B) ours':>28} {'mean (R, G, B) Mitsuba':>28} {'mean diff':>10} {'block RMSE':>11} {'time ours / Mitsuba':>21}")
    for name, (extra_sw, extra_mi) in VARIANTS.items():
        ours, t_ours = scenewright(name, extra_sw, sw_samples)
        ref, t_ref = mitsuba(name, extra_mi, mi_samples)
        save_png(OUT / f"cornell-{name}.png", np.concatenate([ours, ref, np.abs(ours - ref) * 8], axis=1))
        m_ours, m_ref = ours.mean(axis=(0, 1)), ref.mean(axis=(0, 1))
        mean_diff = (m_ours.sum() / m_ref.sum() - 1) * 100
        a, b = blur(ours), blur(ref)
        rmse = np.sqrt(((a - b) ** 2).mean()) / b.mean() * 100
        fmt = lambda m: "(" + ", ".join(f"{v:.4f}" for v in m) + ")"
        print(f"{name:<14} {fmt(m_ours):>28} {fmt(m_ref):>28} {mean_diff:>+9.2f}% {rmse:>10.2f}% {t_ours:>9.1f}s / {t_ref:.0f}s")
    print(f"pictures (ours | Mitsuba | 8x difference): {OUT}/cornell-*.png")


if __name__ == "__main__":
    main()
