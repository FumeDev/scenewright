"""Teach a small network one picture: position in, color out. The result is a "learned texture"
that Scenewright evaluates on the GPU with neuralImage(loadNetwork(...)).

    sw frame examples/courtyard.ts -t 3 --scale 0.2 -o out/n/target.pfm
    .venv-ref/bin/python tools/neural/fit_image.py out/n/target.pfm examples/neural/courtyard [steps]

Also writes <out>.check.f32: the network's own output for every pixel, to compare the GPU against.
"""
import sys
import time
import numpy as np
from mlp import Mlp, read_pfm, to_display

src, out = sys.argv[1], sys.argv[2]
steps = int(sys.argv[3]) if len(sys.argv) > 3 else 4000
target = to_display(read_pfm(src))
h, w, _ = target.shape
ys, xs = np.meshgrid((np.arange(h) + 0.5) / h, (np.arange(w) + 0.5) / w, indexing="ij")
x = np.stack([xs.ravel(), ys.ravel()], 1).astype(np.float32)
y = target.reshape(-1, 3)

net = Mlp(2, [(96, "relu"), (96, "relu"), (96, "relu"), (3, "sigmoid")], frequencies=8, seed=1)
rng = np.random.default_rng(0)
t0 = time.time()
for i in range(steps):
    pick = rng.integers(0, len(x), 16384)
    lr = 2e-3 * (0.02 ** (i / steps))
    loss = net.step(x[pick], y[pick], lr)
    if i % 500 == 0:
        print("step %5d  error %.5f  (%.0f s)" % (i, loss, time.time() - t0))
got = net.forward(x)
mse = float(((got - y) ** 2).mean())
count = net.save(out)
got.astype("<f4").tofile(out + ".check.f32")
print("%d×%d picture → %d weights · PSNR %.1f dB · %.0f s" % (w, h, count, -10 * np.log10(mse), time.time() - t0))
