"""look.py DATA_DIR OUT.png NET.pt:FEATURES:LAYERS... : rows of crops from games kept out of training. From the
left: plain pixels, the reference, then each network."""
import sys, numpy as np, torch, torch.nn.functional as F
from PIL import Image
from nets import SRVGG
data, out, nets = sys.argv[1], sys.argv[2], []
for a in sys.argv[3:]: f, nf, nc = a.rsplit(':', 2); n = SRVGG(int(nf), int(nc)); n.load_state_dict(torch.load(f, map_location='cpu')); nets.append(n.eval())
X, Y, G = (np.load(f'{data}/{k}.npy', mmap_mode='r') for k in 'XYG'); np.random.seed(0); games = np.random.permutation(np.unique(G))[:max(1, len(np.unique(G)) // 20)]
rows = []
with torch.no_grad():
    for g in games[:8]:
        ix = np.flatnonzero(G == g); i = max(ix, key=lambda j: np.abs(np.diff(X[j].astype(int), axis=0)).mean()); x = torch.from_numpy(np.array(X[i])).permute(2, 0, 1)[None].float() / 255
        o = [F.interpolate(x, scale_factor=4), torch.from_numpy(np.array(Y[i])).permute(2, 0, 1)[None].float() / 255] + [n(x).clamp(0, 1) for n in nets]
        rows.append(np.concatenate([(v[0].permute(1, 2, 0).numpy() * 255).astype(np.uint8) for v in o], 1))
Image.fromarray(np.concatenate(rows)).save(out)
