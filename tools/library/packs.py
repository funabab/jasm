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

READ_AHEAD = 65536
ATTEMPTS = 6
MOST_REDIRECTS = 6


class RemoteFile(io.RawIOBase):
    def __init__(self, url, size=0):
        self.url = url
        self.position = 0
        self.buffered = (0, b"")
        self.connection = None
        self.size = size or int(self.request("bytes=0-0")[1].split("/")[-1])

    def request(self, byte_range):
        redirects = failures = 0
        while redirects <= MOST_REDIRECTS:
            try:
                address = urllib.parse.urlsplit(self.url)
                if self.connection is None:
                    self.connection = http.client.HTTPSConnection(address.netloc, timeout=40)
                self.connection.request("GET", address.path, headers={"Range": byte_range})
                response = self.connection.getresponse()
                body = response.read()
                if response.status in (301, 302, 307):
                    self.url = urllib.parse.urljoin(self.url, response.headers["Location"])
                    self.disconnect()
                    redirects += 1
                    continue
                if response.status != 206:
                    raise OSError(f"{response.status} for a part of {self.url}")
                return body, response.headers["Content-Range"]
            except (OSError, http.client.HTTPException) as error:
                self.disconnect()
                failures += 1
                if failures == ATTEMPTS:
                    raise OSError(str(error)) from error
                time.sleep(2 ** (failures - 1))
        raise OSError(f"redirected too often: {self.url}")

    def disconnect(self):
        if self.connection:
            self.connection.close()
            self.connection = None

    def buffer(self, start, length):
        end = min(start + length, self.size) - 1
        self.buffered = (start, self.request(f"bytes={start}-{end}")[0])

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.position

    def seek(self, offset, whence=0):
        self.position = offset + (0, self.position, self.size)[whence]
        return self.position

    def read(self, count=-1):
        rest = self.size - self.position
        count = rest if count is None or count < 0 else min(count, rest)
        if count <= 0:
            return b""
        start, data = self.buffered
        if not (start <= self.position and self.position + count <= start + len(data)):
            self.buffer(self.position, max(count, READ_AHEAD))
            start, data = self.buffered
        part = data[self.position - start : self.position - start + count]
        self.position += len(part)
        return part

    def readinto(self, target):
        part = self.read(len(target))
        target[: len(part)] = part
        return len(part)


this_thread = threading.local()
remote_directories = {}
directory_locks = collections.defaultdict(threading.Lock)


def zip_with_known_directory(known, file):
    copy = object.__new__(zipfile.ZipFile)
    copy.__dict__.update(known.__dict__)
    copy.fp = file
    copy._fileRefCnt = 1
    copy._lock = threading.RLock()
    return copy


def open_remote_pack(item, name):
    key = f"{item}/{name}"
    url = f"https://archive.org/download/{urllib.parse.quote(item)}/{urllib.parse.quote(name)}"
    with directory_locks[key]:
        if key not in remote_directories:
            remote_directories[key] = zipfile.ZipFile(RemoteFile(url))
    known = remote_directories[key]
    return zip_with_known_directory(known, RemoteFile(known.fp.url, known.fp.size))


def open_pack(work, item, name):
    opened = this_thread.__dict__.setdefault("opened", {})
    key = f"{item}/{name}"
    if key not in opened:
        local = work.zips / item / name
        opened[key] = zipfile.ZipFile(local) if local.exists() else open_remote_pack(item, name)
    return opened[key]


def close_connections():
    for pack in this_thread.__dict__.get("opened", {}).values():
        if isinstance(pack.fp, RemoteFile):
            pack.fp.disconnect()


def buffer_member(remote, entry, name):
    header_and_name = len(name) + 500
    remote.seek(entry.header_offset)
    remote.buffer(entry.header_offset, entry.compress_size + header_and_name)


def read_from_pack(work, place):
    item, pack_name, name = place
    if name.startswith("https:") and not (work.zips / item / pack_name).exists():
        with urllib.request.urlopen(name.replace("/cors/", "/download/"), timeout=90) as response:
            return response.read()
    pack = open_pack(work, item, pack_name)
    entry = pack.getinfo(name)
    if isinstance(pack.fp, RemoteFile):
        buffer_member(pack.fp, entry, name)
    return pack.read(entry)


def read_jar(work, sha, place):
    kept = work.jar(sha)
    if kept.exists():
        return kept.read_bytes()
    jar = read_from_pack(work, place)
    if hashlib.sha256(jar).hexdigest()[:32] != sha:
        raise ValueError("another file is there now: " + place[2])
    work.jars.mkdir(exist_ok=True)
    unfinished = kept.with_name(f"{kept.name}.{os.getpid()}.{threading.get_ident()}")
    unfinished.write_bytes(jar)
    os.replace(unfinished, kept)
    return jar


def ascii_place(places):
    return next((place for place in places if place[2].isascii()), None)
