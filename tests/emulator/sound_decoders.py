#!/usr/bin/env python3
"""Compares the emulator's decoders for AMR and SMAF sound with OpenCORE and ffmpeg.

    python3 tests/emulator/sound_decoders.py [--jasm JASM] [--lib LIBRARY] [FILE.amr FILE.mmf ...]

AMR has to come within 20 dB of what OpenCORE decodes, which is what the standard's own source gives. A recording in
SMAF has to be the same as ffmpeg's, sample by sample; notes in SMAF only have to sound. Without files it makes its
own: speech-like sound at all eight AMR rates, a tune and a recording.
JASM is the command-line build, .blood/jasm if not said. Needs brew install opencore-amr ffmpeg.
"""

import argparse
import array
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from sound_samples import AMR_HEADER, SAMPLES_PER_SECOND, OpenCore, write_samples

OPENCORE_OF_HOMEBREW = "/opt/homebrew/opt/opencore-amr/lib/libopencore-amrnb.dylib"
FEWEST_DECIBELS = 20
TOLERATED_SQUARED_ERROR = 40
WAV_HEADER_BYTES = 44
WAV_SAMPLES_PER_SECOND = 88200


def play(jasm, file, folder):
    recording, heard = folder / "recording.pcm", folder / "heard.wav"
    recording.write_bytes(b"")
    heard.write_bytes(b"")
    command = [jasm, file, "--play", "--ms", "60000", "--frames", recording, "--sound", heard]
    subprocess.run(command, capture_output=True)
    return recording.read_bytes(), array.array("h", heard.read_bytes()[WAV_HEADER_BYTES:])


def compare_amr(jasm, open_core, file, folder):
    amr = file.read_bytes()
    if not amr.startswith(AMR_HEADER):
        return None, "is not narrowband AMR"
    expected = open_core.decode(amr)
    decoded = array.array("h", play(jasm, file, folder)[0])
    signal = sum(value * value for value in expected)
    error = sum((ours - theirs) ** 2 for ours, theirs in zip(decoded, expected))
    decibels = 10 * math.log10(max(signal, 1) / max(error, 1))
    is_close = decibels >= FEWEST_DECIBELS or error <= TOLERATED_SQUARED_ERROR * len(expected)
    return (
        len(expected) == len(decoded) and is_close,
        f"{len(decoded) / SAMPLES_PER_SECOND:.2f} s, {decibels:.1f} dB",
    )


def compare_smaf(jasm, file, folder):
    recording, heard = play(jasm, file, folder)
    if not any(heard):
        return False, "is silent"
    if not recording:
        return True, f"notes, {len(heard) / WAV_SAMPLES_PER_SECOND:.2f} s"
    command = ["ffmpeg", "-v", "quiet", "-i", file, "-f", "s16le", "-"]
    expected = subprocess.run(command, capture_output=True).stdout
    pause_before = recording[: -len(expected)] if expected else recording
    is_same = bool(expected) and recording.endswith(expected) and not any(pause_before)
    return is_same, f"recording, {len(recording) // 2} samples"


def read_arguments():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--jasm", default=Path(__file__).resolve().parents[2] / ".blood" / "jasm")
    parser.add_argument("--lib", default=OPENCORE_OF_HOMEBREW)
    parser.add_argument("files", nargs="*", type=Path)
    return parser.parse_args()


def main():
    arguments = read_arguments()
    if not Path(arguments.lib).exists() or not shutil.which("ffmpeg"):
        sys.exit("OpenCORE or ffmpeg is missing: brew install opencore-amr ffmpeg")
    open_core = OpenCore(arguments.lib)
    results = []
    with tempfile.TemporaryDirectory() as name:
        folder = Path(name)
        for file in arguments.files or write_samples(open_core, folder):
            if file.suffix == ".mmf":
                is_right, what = compare_smaf(arguments.jasm, file, folder)
            else:
                is_right, what = compare_amr(arguments.jasm, open_core, file, folder)
            label = "skip" if is_right is None else "ok  " if is_right else "FAIL"
            print(f"{label} {file.name}: {what}")
            if is_right is not None:
                results.append(is_right)
    print(f"{sum(results)} of {len(results)} sounds are decoded right")
    sys.exit(0 if all(results) else 1)


main()
