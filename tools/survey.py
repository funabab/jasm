#!/usr/bin/env python3
"""Runs every JAR below a directory and reports what stops them.

    survey.py JASM DIR OUT.json [--ms 40000] [--limit N] [--frames DIR]

Each game gets a scripted player that presses soft keys, fire and arrows.
"""
import argparse, collections, concurrent.futures as cf, hashlib, json, os, re, subprocess, sys, tempfile

SIZE = re.compile(r'(?<!\d)(\d{3})[xX_](\d{3})(?!\d)')

def keys(ms):
    t, out, i = 3000, [], 0
    turn = ['-5', '-6', '53', '-5', '-7', '-2']
    while t < ms * 0.6:
        out.append(f'{t}:{turn[i % 6]}'); i += 1; t += 1100
    while t < ms:
        k = ['-4', '-5', '-1', '-3', '53'][i % 5]
        out += [f'{t}:d{k}', f'{t + 500}:u{k}']; i += 1; t += 650
    return ' '.join(out)

def run(a, path):
    d = open(path, 'rb').read()
    size = []
    m = SIZE.search(os.path.basename(path))
    if m: size = ['--size', f'{m[1]}x{m[2]}']
    raw = os.path.join(a.tmp, hashlib.md5(path.encode()).hexdigest())
    r = {'path': os.path.relpath(path, a.dir), 'md5': hashlib.md5(d).hexdigest(), 'size': len(d)}
    try:
        p = subprocess.run([a.jasm, path, '--ms', str(a.ms), '--keys', keys(a.ms), '--every', '2000', '--frames', raw] + size,
                           capture_output=True, timeout=25)
        e = p.stderr.decode('utf8', 'replace')
        r['code'] = p.returncode
    except subprocess.TimeoutExpired as x:
        e, r['code'] = (x.stderr or b'').decode('utf8', 'replace'), 'timeout'
    m = re.search(r'^(\d+)x(\d+) (\d+) ms played in (\d+) ms, (\d+) frames', e, re.M)
    if m: r.update(w=int(m[1]), h=int(m[2]), at=int(m[3]), spent=int(m[4]), frames=int(m[5]))
    r['log'] = [l[:300] for l in e.split('\n') if l.strip() and 'ms played' not in l][-40:]
    if os.path.exists(raw):
        b, n = open(raw, 'rb').read(), r.get('w', 0) * r.get('h', 0) * 4
        os.remove(raw)
        shots = [b[i:i + n] for i in range(0, len(b) - n + 1, n)] if n else []
        kinds = {hashlib.md5(s).digest() for s in shots}
        r['views'] = len(kinds)
        # The richest late picture stands for the game.
        best, score = None, 0
        for i, s in enumerate(shots):
            c = len({s[k:k + 4] for k in range(0, len(s), 52)})
            if i >= 3 and c * (1 + i / len(shots)) > score: best, score = s, c * (1 + i / len(shots))
        r['colors'] = round(score)
        if best and a.frames:
            os.makedirs(a.frames, exist_ok=True)
            open(os.path.join(a.frames, r['md5'] + '.raw'), 'wb').write(best)
    return r

if __name__ == '__main__':
    q = argparse.ArgumentParser(); q.add_argument('jasm'); q.add_argument('dir'); q.add_argument('out')
    q.add_argument('--ms', type=int, default=40000); q.add_argument('--limit', type=int, default=0); q.add_argument('--frames'); q.add_argument('--step', type=int, default=1)
    a = q.parse_args(); a.tmp = tempfile.mkdtemp()
    seen, js = set(), []
    for d, _, fs in os.walk(a.dir):
        for f in sorted(fs):
            if f.lower().endswith('.jar'):
                p = os.path.join(d, f); h = hashlib.md5(open(p, 'rb').read()).digest()
                if h not in seen: seen.add(h); js.append(p)
    js = sorted(js)[::a.step]
    if a.limit: js = js[:a.limit]
    with cf.ThreadPoolExecutor(6) as ex: rs = list(ex.map(lambda p: run(a, p), js))
    json.dump(rs, open(a.out, 'w'))
    c = collections.Counter()
    for r in rs:
        l = ' '.join(r['log'])
        c['timeout' if r['code'] == 'timeout' else 'fault' if 'fault:' in l else 'crash' if r['code'] else 'blank' if r.get('views', 0) <= 1 or r.get('colors', 0) < 4 else 'still' if r['views'] < 4 else 'plays'] += 1
    print(len(rs), dict(c))
    why = collections.Counter()
    for r in rs:
        for l in {re.sub(r'\d{3,}', '#', x)[:150] for x in r['log'] if re.search(r'fault|Error|Exception|missing|no native|not found', x)}: why[l] += 1
    for k, n in why.most_common(60): print(n, k)
