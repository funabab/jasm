# frames.py JASM OUT.npz-dir DIR...  plays every game and keeps pictures that differ
import sys, os, re, glob, hashlib, subprocess, tempfile, concurrent.futures as cf
import numpy as np
jasm, out, dirs = sys.argv[1], sys.argv[2], sys.argv[3:]
os.makedirs(out, exist_ok=True)
K = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../keys.txt')).read()
SIZE = re.compile(r'(?<!\d)(\d{3})[xX_](\d{3})(?!\d)')
def go(p):
    raw = tempfile.mktemp(); m = SIZE.search(os.path.basename(p)); sz = ['--size', f'{m[1]}x{m[2]}'] if m else []
    try: e = subprocess.run([jasm, p, '--ms', '88000', '--keys', K, '--every', '700', '--frames', raw] + sz, capture_output=True, timeout=30).stderr.decode('utf8', 'replace')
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
        if len(keep) > 24: keep = [keep[i] for i in np.linspace(0, len(keep) - 1, 24).astype(int)]
        n = len(keep)
        if n and min(w, h) >= 128: np.save(os.path.join(out, hashlib.md5(p.encode()).hexdigest()[:12] + '.npy'), np.stack(keep))
    if os.path.exists(raw): os.remove(raw)
    return p, n
ps = [p for d in dirs for p in sorted(glob.glob(d + '/*.jar'))]
with cf.ThreadPoolExecutor(int(os.environ.get('JOBS', 8))) as x: r = list(x.map(go, ps))
print(len(ps), 'games', sum(n for _, n in r), 'frames')
