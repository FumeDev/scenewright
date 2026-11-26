"""Write a Gaussian splat scene in the file format 3D Gaussian Splatting trainers produce.

A small walled courtyard at dusk: tiled floor, three plastered walls with a bright window and
painted panels, pillars, a bench, two bushes, a glowing lamp, and a sky. Every surface is a layer
of flat, slightly overlapping discs, as a trained capture of it would be.

The file is written the way trainers write it — Y down, colors as the constant spherical-harmonic
term, opacity before its sigmoid, log-scales, a (w, x, y, z) quaternion — so it loads through the
same path as a real capture.

    .venv-ref/bin/python tools/splats/courtyard.py examples/splats/courtyard.ply
"""
import sys
import numpy as np

rng = np.random.default_rng(7)
parts = []  # (positions, normals or None, radius, thickness, colors, opacity)


def surface(origin, u, v, nu, nv, color_fn, normal, spacing):
    """A parallelogram origin + a·u + b·v (a, b in 0..1), covered with discs `spacing` apart."""
    lu, lv = np.linalg.norm(u), np.linalg.norm(v)
    a = (np.arange(int(lu / spacing)) + 0.5) / int(lu / spacing)
    b = (np.arange(int(lv / spacing)) + 0.5) / int(lv / spacing)
    A, B = np.meshgrid(a, b, indexing="ij")
    A, B = A.ravel(), B.ravel()
    # A little disorder, like a trained capture.
    A = A + rng.normal(0, 0.15 * spacing / lu, A.shape)
    B = B + rng.normal(0, 0.15 * spacing / lv, B.shape)
    pos = origin + A[:, None] * u + B[:, None] * v
    col = color_fn(A * lu, B * lv, pos)
    col = col * (1 + rng.normal(0, 0.035, (len(pos), 1)))
    n = np.tile(np.asarray(normal, float), (len(pos), 1))
    parts.append((pos, n, spacing * 0.72, spacing * 0.08, col, 0.96))


def flat(c):
    return lambda a, b, p: np.tile(np.asarray(c, float), (len(a), 1))


S = 0.034

# Floor: 1 m tiles in two stones, with darker joints.
def tiles(a, b, p):
    odd = ((np.floor(a) + np.floor(b)) % 2)[:, None]
    c = odd * np.array([0.60, 0.55, 0.48]) + (1 - odd) * np.array([0.44, 0.41, 0.38])
    joint = (np.minimum(a % 1, 1 - a % 1) < 0.02) | (np.minimum(b % 1, 1 - b % 1) < 0.02)
    c[joint] *= 0.55
    return c


surface(np.array([-5.0, 0, -5]), np.array([10.0, 0, 0]), np.array([0, 0, 10.0]), 0, 0, tiles, [0, 1, 0], S)

# Back wall: warm plaster with three painted panels.
def back(a, b, p):
    c = np.tile(np.array([0.74, 0.70, 0.63]), (len(a), 1))
    for x0, col in [(1.6, [0.78, 0.16, 0.14]), (4.2, [0.14, 0.30, 0.70]), (6.8, [0.92, 0.72, 0.12])]:
        inside = (a > x0) & (a < x0 + 1.6) & (b > 1.0) & (b < 2.6)
        c[inside] = col
    c[b < 0.12] *= 0.6   # skirting
    return c


surface(np.array([-5.0, 0, -5]), np.array([10.0, 0, 0]), np.array([0, 3.4, 0]), 0, 0, back, [0, 0, 1], S)

# Left wall: teal, with a large bright window.
def left(a, b, p):
    c = np.tile(np.array([0.16, 0.40, 0.44]), (len(a), 1))
    window = (a > 3.0) & (a < 7.0) & (b > 0.9) & (b < 2.8)
    c[window] = [1.0, 0.98, 0.93]
    bars = window & ((np.abs(a - 5.0) < 0.04) | (np.abs(b - 1.85) < 0.04))
    c[bars] = [0.25, 0.22, 0.2]
    return c


surface(np.array([-5.0, 0, -5]), np.array([0, 0, 10.0]), np.array([0, 3.4, 0]), 0, 0, left, [1, 0, 0], S)

# Right wall: terracotta, with a dark doorway.
def right(a, b, p):
    c = np.tile(np.array([0.70, 0.36, 0.24]), (len(a), 1))
    door = (a > 5.6) & (a < 7.0) & (b < 2.3)
    c[door] = [0.05, 0.04, 0.04]
    return c


surface(np.array([5.0, 0, -5]), np.array([0, 0, 10.0]), np.array([0, 3.4, 0]), 0, 0, right, [-1, 0, 0], S)


def cylinder(center, radius, height, color, spacing=S):
    n_around = int(2 * np.pi * radius / spacing)
    n_up = int(height / spacing)
    t, h = np.meshgrid((np.arange(n_around) + 0.5) / n_around * 2 * np.pi, (np.arange(n_up) + 0.5) / n_up * height, indexing="ij")
    t, h = t.ravel() + rng.normal(0, 0.1 / n_around, t.size), h.ravel()
    normal = np.stack([np.cos(t), np.zeros_like(t), np.sin(t)], 1)
    pos = np.asarray(center, float) + normal * radius + np.stack([np.zeros_like(h), h, np.zeros_like(h)], 1)
    col = np.tile(np.asarray(color, float), (len(pos), 1)) * (1 + rng.normal(0, 0.04, (len(pos), 1)))
    parts.append((pos, normal, spacing * 0.72, spacing * 0.08, col, 0.96))


def box(lo, hi, color, spacing=S):
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    d = hi - lo
    faces = [
        (lo, [d[0], 0, 0], [0, 0, d[2]], [0, -1, 0]), (lo + [0, d[1], 0], [d[0], 0, 0], [0, 0, d[2]], [0, 1, 0]),
        (lo, [d[0], 0, 0], [0, d[1], 0], [0, 0, -1]), (lo + [0, 0, d[2]], [d[0], 0, 0], [0, d[1], 0], [0, 0, 1]),
        (lo, [0, 0, d[2]], [0, d[1], 0], [-1, 0, 0]), (lo + [d[0], 0, 0], [0, 0, d[2]], [0, d[1], 0], [1, 0, 0]),
    ]
    for o, u, v, n in faces:
        surface(np.asarray(o, float), np.asarray(u, float), np.asarray(v, float), 0, 0, flat(color), n, spacing)


def ball(center, radius, color, count, opacity=0.96, size=None):
    d = rng.normal(size=(count, 3))
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    pos = np.asarray(center, float) + d * radius
    col = np.tile(np.asarray(color, float), (count, 1)) * (1 + rng.normal(0, 0.03, (count, 1)))
    s = size or radius * np.sqrt(4 * np.pi / count) * 0.8
    parts.append((pos, d, s, s * 0.1, col, opacity))


# Pillars, a bench, a lamp.
cylinder([-3.0, 0, -3.2], 0.24, 3.4, [0.83, 0.81, 0.77])
cylinder([3.0, 0, -3.2], 0.24, 3.4, [0.83, 0.81, 0.77])
box([-2.9, 0.0, -4.4], [-1.1, 0.42, -3.9], [0.42, 0.27, 0.16])
cylinder([2.3, 0, -1.6], 0.035, 1.55, [0.12, 0.11, 0.1], spacing=0.02)
ball([2.3, 1.72, -1.6], 0.2, [1.0, 0.86, 0.58], 5000)

# Two bushes: leaves are small ellipsoids pointing every way, in pots.
for cx, cz, r in [(-3.4, 1.8, 0.75), (3.5, 0.9, 0.6)]:
    cylinder([cx, 0, cz], 0.33, 0.5, [0.55, 0.3, 0.2])
    n = 9000
    d = rng.normal(size=(n, 3))
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    pos = np.array([cx, 0.5 + r * 0.9, cz]) + d * r * rng.uniform(0.25, 1.0, (n, 1)) ** 0.6 * [1, 0.9, 1]
    shade = rng.uniform(0.55, 1.15, (n, 1))
    col = np.array([0.16, 0.42, 0.14]) * shade + rng.normal(0, 0.02, (n, 3))
    parts.append((pos, rng.normal(size=(n, 3)), 0.045, 0.008, col, 0.9))

# The sky: a dome of very large soft splats, warm at the horizon and blue overhead.
n = 2600
d = rng.normal(size=(n, 3))
d[:, 1] = np.abs(d[:, 1]) * 0.9 + 0.02
d /= np.linalg.norm(d, axis=1, keepdims=True)
up = d[:, 1:2]
col = (1 - up) ** 2.2 * np.array([0.98, 0.78, 0.6]) + (1 - (1 - up) ** 2.2) * np.array([0.56, 0.64, 0.78])
parts.append((d * 60.0, -d, 5.0, 0.5, col, 0.99))


def quaternion_to(normal):
    """Rotation taking the disc's thin axis (z) onto `normal`, as (w, x, y, z)."""
    n = normal / np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
    z = np.array([0.0, 0, 1])
    axis = np.cross(np.tile(z, (len(n), 1)), n)
    w = 1 + n[:, 2]
    opposite = w < 1e-6
    axis[opposite] = [1, 0, 0]
    q = np.concatenate([w[:, None], axis], 1)
    q[opposite, 0] = 0
    return q / np.linalg.norm(q, axis=1, keepdims=True)


rows = []
for pos, normal, radius, thickness, col, opacity in parts:
    count = len(pos)
    q = quaternion_to(normal)
    scale = np.tile(np.log([radius, radius, thickness]), (count, 1)) + rng.normal(0, 0.08, (count, 3))
    col = np.clip(col, 0.003, 0.997)
    f_dc = (col - 0.5) / 0.28209479177387814
    o = np.full((count, 1), np.log(opacity / (1 - opacity)))
    # Trainers work in the camera convention of their input (Y down, Z forward): turn the scene half
    # a turn about X, which a loader then undoes with `rotate: [180, 0, 0]`.
    flip = np.array([1.0, -1, -1])
    pos = pos * flip
    # The same half-turn applied to the quaternion (pre-multiply by a 180° turn about X = (0, 1, 0, 0)).
    w, x, y, z = q.T
    q = np.stack([-x, w, -z, y], 1)
    rows.append(np.concatenate([pos, np.zeros((count, 3)), f_dc, o, scale, q], 1))

data = np.concatenate(rows).astype("<f4")
names = ["x", "y", "z", "nx", "ny", "nz", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
header = "ply\nformat binary_little_endian 1.0\nelement vertex %d\n" % len(data) + "".join("property float %s\n" % n for n in names) + "end_header\n"
out = sys.argv[1] if len(sys.argv) > 1 else "examples/splats/courtyard.ply"
with open(out, "wb") as f:
    f.write(header.encode())
    f.write(data.tobytes())
print("%d splats → %s (%.1f MB)" % (len(data), out, (len(header) + data.nbytes) / 1e6))
