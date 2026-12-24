# frames.py JASM OUT_DIR DIR...  plays every game and keeps pictures that differ. JASM is the native player
# or the web core (jasm.wasm, played with Node).
import sys, os, re, glob, hashlib, subprocess, tempfile, concurrent.futures as cf
import numpy as np
jasm, out, dirs = sys.argv[1], sys.argv[2], sys.argv[3:]
os.makedirs(out, exist_ok=True)
here = os.path.dirname(os.path.abspath(__file__)); MOST = int(os.environ.get('MOST', 24))
K = open(next(p for p in (here + '/keys.txt', here + '/../keys.txt') if os.path.exists(p))).read()
SIZE = re.compile(r'(?<!\d)(\d{3})[xX_](\d{3})(?!\d)')
def go(p):
    raw = tempfile.mktemp(); m = SIZE.search(os.path.basename(p)); sz = ['--size', f'{m[1]}x{m[2]}'] if m else []
    try: e = subprocess.run(['node', here + '/play.mjs', jasm, p, raw, K, '60000', '600'] if jasm.endswith('.wasm') else [jasm, p, '--ms', '88000', '--keys', K, '--every', '700', '--frames', raw] + sz, capture_output=True, timeout=90).stderr.decode('utf8', 'replace')
    except subprocess.TimeoutExpired: e = ''
    m = re.search(r'^(\d+)x(\d+) \d+ ms played', e, re.M); n = 0
    if m and os.path.exists(raw):
        w, h = int(m[1]), int(m[2]); a = np.fromfile(raw, np.uint8); a = a[:len(a) // (w * h * 4) * (w * h * 4)].reshape(-1, h, w, 4)[..., 2::-1]
        keep, small = [], []
        for f in a:
            if len(np.unique(f.reshape(-1, 3)[::17], axis=0)) < 12: continue
            s = f[::8, ::8].astype(np.int16)
            if any(np.abs(s - t).mean() < 6 for t in small): continue
            keep.append(f); small.append(s)
        if len(keep) > MOST: keep = [keep[i] for i in np.linspace(0, len(keep) - 1, MOST).astype(int)]
        n = len(keep)
        if n and min(w, h) >= 128: np.save(os.path.join(out, hashlib.md5(p.encode()).hexdigest()[:12] + '.npy'), np.stack(keep))
    if os.path.exists(raw): os.remove(raw)
    return p, n
ps = [p for d in dirs for p in sorted(glob.glob(d + '/*.jar'))]
with cf.ThreadPoolExecutor(int(os.environ.get('JOBS', 8))) as x:
    r = []
    for v in x.map(go, ps):
        r.append(v)
        if len(r) % 100 == 0: print(len(r), 'of', len(ps), flush=True)
print(len(ps), 'games,', sum(n > 0 for _, n in r), 'with pictures,', sum(n for _, n in r), 'frames')
