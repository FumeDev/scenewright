"""A small multi-layer perceptron in numpy: forward, backward, Adam, and the file format
Scenewright's loadNetwork() reads (a .json describing the layers and a .f32 of weights).

Used by fit_image.py and fit_filter.py. No deep-learning framework needed.
"""
import json
import numpy as np

ACT = {
    "linear": (lambda s: s, lambda s, a: np.ones_like(s)),
    "relu": (lambda s: np.maximum(s, 0), lambda s, a: (s > 0).astype(s.dtype)),
    "leaky": (lambda s: np.maximum(s, 0.01 * s), lambda s, a: np.where(s > 0, 1.0, 0.01).astype(s.dtype)),
    "tanh": (np.tanh, lambda s, a: 1 - a * a),
    "sigmoid": (lambda s: 1 / (1 + np.exp(-s)), lambda s, a: a * (1 - a)),
    "sin": (np.sin, lambda s, a: np.cos(s)),
}


def encode(x, frequencies, identity=True):
    """Each input, then sin and cos of it at rising frequencies — in the order the WGSL uses."""
    cols = []
    for j in range(x.shape[1]):
        if identity:
            cols.append(x[:, j])
        f = np.pi
        for _ in range(frequencies):
            cols.append(np.sin(f * x[:, j]))
            cols.append(np.cos(f * x[:, j]))
            f *= 2
    return np.stack(cols, 1).astype(np.float32)


class Mlp:
    def __init__(self, inputs, layers, frequencies=0, identity=True, seed=0):
        self.inputs, self.layers, self.frequencies, self.identity = inputs, layers, frequencies, identity
        rng = np.random.default_rng(seed)
        widths = [inputs * ((1 if identity else 0) + 2 * frequencies)] + [units for units, _ in layers]
        self.w, self.b = [], []
        for nin, nout in zip(widths[:-1], widths[1:]):
            self.w.append((rng.normal(0, np.sqrt(2 / nin), (nout, nin))).astype(np.float32))
            self.b.append(np.zeros(nout, np.float32))
        self.m = [np.zeros_like(p) for p in self.w + self.b]
        self.v = [np.zeros_like(p) for p in self.w + self.b]
        self.t = 0

    def forward(self, x, keep=False):
        a = encode(x, self.frequencies, self.identity) if self.frequencies or not self.identity else x.astype(np.float32)
        trace = [a]
        for w, b, (_, act) in zip(self.w, self.b, self.layers):
            s = a @ w.T + b
            a = ACT[act][0](s)
            trace.append((s, a))
        return (a, trace) if keep else a

    def step(self, x, target, lr):
        """One Adam step on the mean squared error. Returns the error before the step."""
        out, trace = self.forward(x, keep=True)
        err = out - target
        grad = 2 * err / err.size
        gw, gb = [None] * len(self.w), [None] * len(self.w)
        for k in reversed(range(len(self.w))):
            s, a = trace[k + 1]
            grad = grad * ACT[self.layers[k][1]][1](s, a)
            before = trace[k] if k == 0 else trace[k][1]
            gw[k] = grad.T @ before
            gb[k] = grad.sum(0)
            grad = grad @ self.w[k]
        self.t += 1
        for i, (p, g) in enumerate(zip(self.w + self.b, gw + gb)):
            self.m[i] = 0.9 * self.m[i] + 0.1 * g
            self.v[i] = 0.999 * self.v[i] + 0.001 * g * g
            p -= lr * (self.m[i] / (1 - 0.9 ** self.t)) / (np.sqrt(self.v[i] / (1 - 0.999 ** self.t)) + 1e-8)
        return float((err ** 2).mean())

    def save(self, path):
        """path.json and path.f32 — per layer: the weight matrix row by row, then the biases."""
        flat = np.concatenate([np.concatenate([w.ravel(), b]) for w, b in zip(self.w, self.b)]).astype("<f4")
        name = path.split("/")[-1]
        with open(path + ".f32", "wb") as f:
            f.write(flat.tobytes())
        spec = {"inputs": self.inputs, "layers": [{"units": u, "activation": a} for u, a in self.layers], "weights": name + ".f32"}
        if self.frequencies or not self.identity:
            spec["encoding"] = {"frequencies": self.frequencies, "identity": self.identity}
        with open(path + ".json", "w") as f:
            json.dump(spec, f, indent=2)
        return len(flat)


def read_pfm(path):
    """A float picture written by `sw frame -o x.pfm`: scene-linear RGB, rows top to bottom."""
    with open(path, "rb") as f:
        assert f.readline().strip() == b"PF"
        w, h = map(int, f.readline().split())
        f.readline()
        data = np.frombuffer(f.read(), "<f4").reshape(h, w, 3)
    return data[::-1].copy()


def to_display(linear):
    c = np.clip(linear, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055).astype(np.float32)
