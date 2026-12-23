"""export.py NET.pt OUT.bin : writes a trained network as half floats in the order web/js/screen.js
reads them: for each layer 4x4 matrices by output group, pixel and input group, then bias, then slopes."""
import sys, numpy as np, torch
d = torch.load(sys.argv[1], map_location='cpu'); d = [d[k].float().numpy() for k in d]
out, layers, i = [], 0, 0
nf = d[0].shape[0]
while i < len(d):
    w, b = d[i], d[i + 1]; i += 2; layers += 1
    if w.shape[1] == 3: w = np.pad(w, ((0, 0), (0, 1), (0, 0), (0, 0)))
    o, n = w.shape[:2]
    # o, in, y, x -> out group, y, x, in group, in (column), out (row)
    out.append(w.reshape(o // 4, 4, n // 4, 4, 3, 3).transpose(0, 4, 5, 2, 3, 1).ravel()); out.append(b)
    if i < len(d): out.append(d[i]); i += 1
v = np.concatenate(out).astype(np.float16)
open(sys.argv[2], 'wb').write(np.array([0x3150554A, nf, layers, 0], np.uint32).tobytes() + v.tobytes())
print(nf, layers, v.size, 'weights,', 16 + v.nbytes, 'bytes')
