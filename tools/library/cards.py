"""The pictures of the games for shared links, web/pictures/CARD.png.  cards.py WORK JOBS [SECONDS]
Plays each game to the moment play.py found for it, has the picture drawn (cards.ts, card.html) and packs it into 128 colours.
What is there already is not made again. Pictures no game of the list has any more are left: `node tools/emulator/release-files.ts release pictures` leaves them out."""

import base64
import concurrent.futures as cf
import json
import os
import select
import shutil
import subprocess
import sys
import tempfile
import threading
import time

WORK = os.path.abspath(sys.argv[1])
JOBS = int(sys.argv[2])
END = time.time() + float(sys.argv[3]) if len(sys.argv) > 3 else 9e18
H = os.path.dirname(os.path.abspath(__file__))
OUT = H + "/../../web/pictures"
SHOTS = WORK + "/shots"
sys.path[:0] = [H]
import numpy as np
import packs
from PIL import Image

COLOURS = 128
os.nice(5)
os.makedirs(OUT, exist_ok=True)
os.makedirs(SHOTS, exist_ok=True)
tmp = tempfile.mkdtemp()
mine = threading.local()
every = []
AT = {j["sha"]: j["at"] for g in json.load(open(WORK + "/picks.json")) for j in g["jars"]}


def ask(q, limit=90):
    mine.n = getattr(mine, "n", 0) + 1
    if mine.n % 80 == 0 and getattr(mine, "p", None):
        mine.p.kill()
        mine.p.wait()
        mine.p = None
    if getattr(mine, "p", None) is None or mine.p.poll() is not None:
        mine.p = subprocess.Popen(
            ["node", H + "/ask.ts"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
        )
        every.append(mine.p)
    try:
        mine.p.stdin.write((json.dumps(q) + "\n").encode())
        mine.p.stdin.flush()
        if select.select([mine.p.stdout], [], [], limit)[0] and (l := mine.p.stdout.readline()):
            return json.loads(l)
    except BrokenPipeError:
        pass
    mine.p.kill()
    mine.p.wait()
    mine.p = None
    return dict(bad="no answer")


bad = []
packing = []
done = 0
t0 = time.time()
lock = threading.Lock()


def art(g):
    """The game's own picture, or None: then its painted cover stands in."""
    if not g["still"]:
        return None
    sha = base64.urlsafe_b64decode(g["sum"] + "==").hex()
    p = f"{SHOTS}/{sha}-{'o' if 'until' in g else g['still']}.png"
    if (
        not os.path.exists(p) or "x".join(map(str, Image.open(p).size)) != g["screen"]
    ):  # one kept may be from before its screen was corrected
        try:
            packs.jar(WORK, sha, AT.get(sha))
            r = ask(
                dict(
                    shot=f"{WORK}/jars/{sha}.jar",
                    screen=list(map(int, g["screen"].split("x"))),
                    attrs="".join(f"{a}: {b}\n" for a, b in (g.get("attrs") or {}).items()),
                    moment=g["still"],
                    **{k: g[k] for k in ("keys", "until") if k in g},
                    to=p,
                )
            )
        except Exception as e:
            r = dict(bad=repr(e)[:150])
        if r.get("bad") or r["rate"] < 0.02:
            bad.append((g["title"], r))
            if os.path.exists(p):
                os.remove(p)
            return None
    if g.get("turn"):  # drawn sideways: upright here as in the player
        q = p[:-4] + "-" + g["turn"] + ".png"
        if not os.path.exists(q) or os.path.getmtime(q) < os.path.getmtime(p):
            Image.open(p).transpose(
                Image.Transpose.ROTATE_90 if g["turn"] == "ccw" else Image.Transpose.ROTATE_270
            ).save(q)
        return q
    return p


# The colours of the words and the mark are always kept whole; the rest are the game's own.
OWN = (
    [c for v in range(23, 231, 15) for c in (v,) * 3]
    + [142] * 3
    + [230] * 3
    + [190, 92, 86, 240, 230, 228, 130, 60, 56, 84, 42, 40]
)


def pack(name):
    im = Image.open(f"{tmp}/{name}.png").convert("RGB")
    n = len(OWN) // 3
    few = im.crop((400, 0, 1200, 630)).quantize(COLOURS - n, Image.Quantize.MEDIANCUT)
    p = Image.new("P", (1, 1))
    p.putpalette((OWN + few.getpalette()[: (COLOURS - n) * 3] + OWN[:3] * 256)[:768])
    q = np.array(im.quantize(palette=p, dither=Image.Dither.NONE))
    rgb = np.array(im).astype(np.uint32)
    rgb = rgb[..., 0] << 16 | rgb[..., 1] << 8 | rgb[..., 2]
    q[q >= COLOURS] = 0
    for i in range(n):
        q[rgb == (OWN[i * 3] << 16 | OWN[i * 3 + 1] << 8 | OWN[i * 3 + 2])] = i  # Pillow takes a near one for these
    out = Image.fromarray(q, "P")
    out.putpalette(p.getpalette()[: COLOURS * 3])
    out.save(f"{tmp}/{name}.p.png", optimize=True)
    shutil.move(f"{tmp}/{name}.p.png", f"{OUT}/{name}.png")
    os.remove(f"{tmp}/{name}.png")


if __name__ == "__main__":
    G = [
        json.loads(l)
        for l in subprocess.run(
            ["node", H + "/cards.ts", "list", OUT], capture_output=True, text=True, check=True
        ).stdout.splitlines()
    ]
    print(len(G), "pictures to make", flush=True)
    draw = subprocess.Popen(
        ["node", H + "/cards.ts", "draw", tmp], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    )

    def one(g):
        if time.time() > END:
            return
        a = art(g)
        with lock:
            draw.stdin.write(
                json.dumps(
                    dict(
                        card=g["card"],
                        title=g["title"],
                        maker=g.get("maker"),
                        screen="x".join(g["screen"].split("x")[::-1]) if g.get("turn") else g["screen"],
                        art=a,
                    )
                )
                + "\n"
            )
            draw.stdin.flush()

    def feed():
        with cf.ThreadPoolExecutor(JOBS) as x:
            list(x.map(one, G))
        draw.stdin.close()

    f = threading.Thread(target=feed)
    f.start()
    with cf.ThreadPoolExecutor(3) as x:
        for l in draw.stdout:
            r = json.loads(l)
            if "bad" in r:
                bad.append((r["card"], r))
                continue
            packing.append(x.submit(pack, r["card"]))
            done += 1
            if done % 500 == 0:
                print(done, round(time.time() - t0), "s", len(bad), "without their own", flush=True)
    f.join()
    [p.result() for p in packing]
    [p.kill() for p in every]
    shutil.rmtree(tmp, ignore_errors=True)
    print(
        done,
        "made in",
        round(time.time() - t0),
        "s;",
        len(bad),
        "show the painted cover although a moment was known:",
        bad[:12],
    )
