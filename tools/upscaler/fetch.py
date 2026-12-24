"""fetch.py CATALOG.json OUT_DIR : downloads the games of a list from the Internet Archive."""
import sys, os, json, re, time, urllib.parse as u, urllib.request as r, concurrent.futures as cf
d = json.load(open(sys.argv[1])); out = sys.argv[2]; os.makedirs(out, exist_ok=True)
def one(g):
    f = g['file']; url = f if f.startswith('http') else d['base'] + '/'.join(map(u.quote, f.split('/'))); to = os.path.join(out, re.sub(r'[^\w.()-]+', '_', u.unquote(url.split('/')[-1])))
    if os.path.exists(to): return 1
    for k in range(4):
        try:
            b = r.urlopen(url, timeout=60).read()
            if b[:2] != b'PK': return 0
            open(to + '.part', 'wb').write(b); os.rename(to + '.part', to); return 1
        except Exception: time.sleep(3 * (k + 1))
    return 0
with cf.ThreadPoolExecutor(6) as x: n = sum(x.map(one, d['games']))
print(n, 'of', len(d['games']), 'games')
