#!/usr/bin/env python3
"""Checks the decoders for AMR and SMAF sound (core/amr.blood, core/smaf.blood).

    sounds_test.py [--jasm .blood/jasm] FILE...

AMR files (.amr) are compared with OpenCORE's decoder, which gives what the standard's own source
gives, and fail below 20 dB of signal to noise. SMAF recordings (.mmf) must come out as ffmpeg has
them, sample by sample. SMAF notes only have to sound. Without files it makes its own:
speech-like sound coded at all eight AMR rates, a tune and a recording. Needs OpenCORE (brew
install opencore-amr), ffmpeg and the command-line build.
"""

import argparse
import array
import ctypes
import math
import os
import random
import struct
import subprocess
import sys
import tempfile

SIZES = [12, 13, 15, 17, 19, 20, 26, 31, 5, 0, 0, 0, 0, 0, 0, 0]
root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
q = argparse.ArgumentParser()
q.add_argument("--jasm", default=os.path.join(root, ".blood", "jasm"))
q.add_argument("files", nargs="*")
q.add_argument("--lib", default="/opt/homebrew/opt/opencore-amr/lib/libopencore-amrnb.dylib")
a = q.parse_args()
L = ctypes.CDLL(a.lib)
for f in (L.Decoder_Interface_init, L.Encoder_Interface_init):
    f.restype = ctypes.c_void_p
L.Decoder_Interface_Decode.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.POINTER(ctypes.c_short), ctypes.c_int]
L.Encoder_Interface_Encode.argtypes = [
    ctypes.c_void_p,
    ctypes.c_int,
    ctypes.POINTER(ctypes.c_short),
    ctypes.c_char_p,
    ctypes.c_int,
]


def reference(b):
    d, out, at, buf = ctypes.c_void_p(L.Decoder_Interface_init()), array.array("h"), 6, (ctypes.c_short * 160)()
    while at < len(b):
        n = 1 + SIZES[(b[at] >> 3) & 15]
        if at + n > len(b):
            break
        L.Decoder_Interface_Decode(d, b[at : at + n], buf, 0)
        out.extend(buf)
        at += n
    return out


def samples(folder):
    """Two seconds of speech-like sound at each rate: a swept buzz that comes and goes, with noise."""
    r, x, phase = random.Random(1), [], 0.0
    for i in range(16000):
        phase += (90 + 160 * abs(math.sin(i / 5000))) / 8000
        buzz = sum(math.sin(2 * math.pi * phase * k) / k * (1.5 if 400 < k * 130 < 900 else 1) for k in range(1, 14))
        x.append(int(3000 * max(0.0, math.sin(i / 900)) * buzz + r.gauss(0, 200 + 900 * (i // 4000 % 2))))
    files = []
    for mode in range(8):
        e, out, buf = (
            ctypes.c_void_p(L.Encoder_Interface_init(0)),
            bytearray(b"#!AMR\n"),
            ctypes.create_string_buffer(64),
        )
        for i in range(0, len(x), 160):
            n = L.Encoder_Interface_Encode(
                e, mode, (ctypes.c_short * 160)(*(max(-32768, min(32767, v)) for v in x[i : i + 160])), buf, 0
            )
            out += buf.raw[:n]
        files.append(os.path.join(folder, f"made{mode}.amr"))
        open(files[-1], "wb").write(out)
    # Channel 0: program 7, an octave up, four notes; channel 1: a drum in the drum bank.
    tune = bytes(
        [
            0,
            0,
            0x30,
            7,
            0,
            0,
            0x32,
            1,
            0,
            0x1C,
            40,
            40,
            0x24,
            40,
            40,
            0x28,
            40,
            40,
            0x2C,
            0x80,
            2,
            0,
            0,
            0x71,
            128,
            0,
            0,
            0x70,
            38,
            0x80,
            2,
            0x51,
            1,
            0,
            0,
            0,
            0,
        ]
    )

    def chunk(name, d):
        return name + struct.pack(">I", len(d)) + d

    for name, body in (
        ("tune", chunk(b"MTR\x01", bytes([0, 0, 2, 2, 0, 0]) + chunk(b"Mtsq", tune))),
        (
            "voice",
            chunk(
                b"ATR\0",
                bytes([0, 0, 0x11, 0, 2, 2])
                + chunk(b"Atsq", bytes([0, 1, 125, 255, 0, 0, 0, 0, 0]))
                + chunk(b"Awa\x01", bytes(r.randrange(256) for _ in range(2000))),
            ),
        ),
    ):
        files.append(os.path.join(folder, name + ".mmf"))
        open(files[-1], "wb").write(chunk(b"MMMD", chunk(b"CNTI", bytes(5)) + body + b"\0\0"))
    return files


def ours(f, t):
    """The samples of a recording, and the seconds and loudness of what is heard."""
    pcm, wav = os.path.join(t, "o.pcm"), os.path.join(t, "o.wav")
    for x in (pcm, wav):
        open(x, "wb").close()
    subprocess.run([a.jasm, f, "--play", "--ms", "60000", "--frames", pcm, "--sound", wav], capture_output=True)
    w = array.array("h", open(wav, "rb").read()[44:])
    return open(pcm, "rb").read(), len(w) / 88200, max(map(abs, w), default=0)


with tempfile.TemporaryDirectory() as t:
    files = a.files or samples(t)
    bad, tried = [], 0
    for f in files:
        if f.endswith(".mmf"):
            pcm, long, loud = ours(f, t)
            tried += 1
            want = (
                subprocess.run(["ffmpeg", "-v", "quiet", "-i", f, "-f", "s16le", "-"], capture_output=True).stdout
                if pcm
                else b""
            )
            # A pause before the recording is ours alone; ffmpeg does not read the sequence.
            wrong = (
                "silent"
                if not loud
                else "not what ffmpeg decodes"
                if pcm and not (want and pcm.endswith(want) and not any(pcm[: -len(want)]))
                else None
            )
            what = f"recording, {len(pcm) // 2} samples" if pcm else f"notes, {long:.2f} s"
            print(f"{'FAIL' if wrong else 'ok  '} {os.path.basename(f):24} {what}{'  ' + wrong if wrong else ''}")
            if wrong:
                bad.append(f)
            continue
        b = open(f, "rb").read()
        if not b.startswith(b"#!AMR\n"):
            print(f"skip {os.path.basename(f):24} not narrowband AMR")
            continue
        tried += 1
        want, got = reference(b), array.array("h", ours(f, t)[0])
        s, e = sum(v * v for v in want), sum((v - w) ** 2 for v, w in zip(want, got))
        db = 10 * math.log10(max(s, 1) / max(e, 1))
        # OpenCORE drops the last three bits, an error of about 3 a sample; next to nothing else counts.
        ok = len(want) == len(got) and (db >= 20 or e <= 40 * len(want))
        print(
            f"{'ok  ' if ok else 'FAIL'} {os.path.basename(f):24} rate {(b[6] >> 3) & 15}  {len(got) / 8000:5.2f} s  {db:5.1f} dB  error {math.sqrt(e / max(len(want), 1)):.1f}"
        )
        if not ok:
            bad.append(f)
    print(f"sounds: {tried - len(bad)} of {tried} match")
    sys.exit(1 if bad else 0)
