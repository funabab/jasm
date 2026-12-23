"""data.py FRAMES_DIR OUT_DIR [CROPS_PER_FRAME] : cuts training crops (X), the reference pictures of them (Y)
and the number of the game each came from (G). The reference is what a large public network draws, with every
speck of the original it rubbed out put back (target.py)."""
import sys, os, glob, time, numpy as np, torch
from numpy.lib.format import open_memmap
from nets import teacher
from target import both
src, out, per = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 3
d = 'cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu'; half = d != 'cpu'
t = teacher('realesr-general-wdn-x4v3').to(d); t = t.half() if half else t
os.makedirs(out, exist_ok=True); np.random.seed(1); N = 80; t0 = time.time(); fs = sorted(glob.glob(src + '/*.npy'))
total = sum(np.load(f, mmap_mode='r').shape[0] for f in fs) * per
X = open_memmap(out + '/x.tmp.npy', 'w+', np.uint8, (total, N, N, 3)); Y = open_memmap(out + '/y.tmp.npy', 'w+', np.uint8, (total, N * 4, N * 4, 3)); G = []
with torch.no_grad():
    for g, f in enumerate(fs):
        if g % 25 == 0: print(f'{g}/{len(fs)} games, {len(G)} crops, {time.time() - t0:.0f} s', flush=True)
        for im in np.load(f):
            h, w, _ = im.shape
            if min(h, w) < N: continue
            # The whole frame goes through, so crops have their surroundings.
            i = torch.from_numpy(im.copy()).permute(2, 0, 1)[None].to(d).float() / 255; y = None; got = 0
            for _ in range(per * 3):
                a, b = np.random.randint(0, h - N + 1), np.random.randint(0, w - N + 1); c = im[a:a + N, b:b + N]
                if len(np.unique(c.reshape(-1, 3)[::7], axis=0)) < 10: continue
                if y is None: y = (both(t(i.half() if half else i).float().clamp(0, 1), i) * 255).round().byte()[0].permute(1, 2, 0).cpu().numpy()
                k = len(G); X[k] = c; Y[k] = y[a * 4:(a + N) * 4, b * 4:(b + N) * 4]; G.append(g); got += 1
                if got == per: break
        if d == 'mps': torch.mps.empty_cache()
n = len(G)
for v, k in ((X, 'X'), (Y, 'Y')):
    o = open_memmap(f'{out}/{k}.npy', 'w+', np.uint8, (n, *v.shape[1:]))
    for j in range(0, n, 512): o[j:j + 512] = v[j:min(n, j + 512)]
    o.flush(); os.remove(f'{out}/{k.lower()}.tmp.npy')
np.save(out + '/G.npy', np.array(G, np.int32)); print(n, 'crops')
