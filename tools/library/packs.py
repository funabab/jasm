"""Opens a pack of WORK/zips, or where it is not there any more the Archive's own, of which only the parts asked for are read."""

import collections
import hashlib
import http.client
import io
import os
import threading
import time
import urllib.parse
import urllib.request
import zipfile


class Remote(io.RawIOBase):
    def __init__(s, url, size=0):
        s.url = url
        s.at = 0
        s.have = (0, b"")
        s.line = None
        s.size = size or int(s.ask("bytes=0-0")[1].split("/")[-1])

    def ask(s, span):
        # The connection stays open for the next part.
        for t in range(7):
            try:
                u = urllib.parse.urlsplit(s.url)
                if s.line is None:
                    s.line = http.client.HTTPSConnection(u.netloc, timeout=40)
                s.line.request("GET", u.path, headers={"Range": span})
                r = s.line.getresponse()
                b = r.read()
                if r.status in (301, 302, 307):
                    s.url = urllib.parse.urljoin(s.url, r.headers["Location"])
                    s.line.close()
                    s.line = None
                    continue
                if r.status != 206:
                    raise OSError(f"{r.status} for a part of {s.url}")
                return b, r.headers["Content-Range"]
            except (OSError, http.client.HTTPException) as e:
                if s.line:
                    s.line.close()
                    s.line = None
                if t > 4:
                    raise OSError(str(e)) from e
                time.sleep(2**t)
        raise OSError("sent around in circles")

    def seekable(s):
        return True

    def readable(s):
        return True

    def tell(s):
        return s.at

    def seek(s, n, how=0):
        s.at = n + (0, s.at, s.size)[how]
        return s.at

    def read(s, n=-1):
        n = s.size - s.at if n is None or n < 0 else min(n, s.size - s.at)
        a, b = s.have
        if n <= 0:
            return b""
        if not (a <= s.at and s.at + n <= a + len(b)):
            a = s.at
            b = s.ask(f"bytes={a}-{min(a + max(n, 65536), s.size) - 1}")[0]
            s.have = (a, b)
        r = b[s.at - a : s.at - a + n]
        s.at += len(r)
        return r

    def readinto(s, b):
        r = s.read(len(b))
        b[: len(r)] = r
        return len(r)


mine = threading.local()
lists = {}
lock = collections.defaultdict(threading.Lock)


def pack(work, item, name):
    """The zip, one for each thread. What is in it is read once for all."""
    k = item + "/" + name
    H = mine.__dict__.setdefault("open", {})
    if k not in H:
        p = f"{work}/zips/{k}"
        if os.path.exists(p):
            H[k] = zipfile.ZipFile(p)
        else:
            u = "https://archive.org/download/" + urllib.parse.quote(item) + "/" + urllib.parse.quote(name)
            with lock[k]:
                if k not in lists:
                    z = zipfile.ZipFile(Remote(u))
                    lists[k] = (z.fp.url, z)
            url, z = lists[k]
            own = Remote(url, z.fp.size)
            y = object.__new__(zipfile.ZipFile)
            y.__dict__.update(z.__dict__)
            y.fp = own
            y._fileRefCnt = 1
            y._lock = threading.RLock()
            H[k] = y
    return H[k]


def close():
    for y in mine.__dict__.get("open", {}).values():
        if isinstance(y.fp, Remote) and y.fp.line:
            y.fp.line.close()
            y.fp.line = None


def jar(work, sha, at):
    """The bytes of a JAR, kept in WORK/jars."""
    p = f"{work}/jars/{sha}.jar"
    if os.path.exists(p):
        return open(p, "rb").read()
    item, z, n = at
    local = os.path.exists(f"{work}/zips/{item}/{z}")
    if n.startswith("https:") and not local:
        with urllib.request.urlopen(n.replace("/cors/", "/download/"), timeout=90) as r:
            d = r.read()
    else:
        y = pack(work, item, z)
        i = y.getinfo(n)
        if isinstance(y.fp, Remote):
            y.fp.seek(i.header_offset)
            y.fp.have = (
                y.fp.at,
                y.fp.ask(f"bytes={y.fp.at}-{min(y.fp.at + i.compress_size + len(n) + 500, y.fp.size) - 1}")[0],
            )
        d = y.read(i)
    if hashlib.sha256(d).hexdigest()[:32] != sha:
        raise ValueError("another file is there now: " + n)
    with open(f"{p}.{threading.get_ident()}", "wb") as f:
        f.write(d)
    os.replace(f.name, p)
    return d
