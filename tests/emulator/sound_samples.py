import ctypes
import math
import random
import struct

SAMPLES_PER_SECOND = 8000
SAMPLES_PER_FRAME = 160
AMR_HEADER = b"#!AMR\n"
AMR_FRAME_BYTES = [12, 13, 15, 17, 19, 20, 26, 31, 5, 0, 0, 0, 0, 0, 0, 0]
RECORDING_BYTES = 2000

PROGRAM, OCTAVE = 0x30, 0x32
DRUM_BANK = 0x71
LOW_NOTE, MIDDLE_NOTE, HIGH_NOTE, HIGHEST_NOTE = 0x1C, 0x24, 0x28, 0x2C
TUNE = bytes(
    [
        *(0, 0, PROGRAM, 7),
        *(0, 0, OCTAVE, 1),
        *(0, LOW_NOTE, 40),
        *(40, MIDDLE_NOTE, 40),
        *(40, HIGH_NOTE, 40),
        *(40, HIGHEST_NOTE, 0x80, 2),
        *(0, 0, DRUM_BANK, 128),
        *(0, 0, 0x70, 38),
        *(0x80, 2, 0x51, 1),
        *(0, 0, 0, 0),
    ]
)


class OpenCore:
    def __init__(self, library):
        self.library = ctypes.CDLL(library)
        samples = ctypes.POINTER(ctypes.c_short)
        self.library.Decoder_Interface_init.restype = ctypes.c_void_p
        self.library.Encoder_Interface_init.restype = ctypes.c_void_p
        self.library.Decoder_Interface_Decode.argtypes = [ctypes.c_void_p, ctypes.c_char_p, samples, ctypes.c_int]
        self.library.Encoder_Interface_Encode.argtypes = [
            ctypes.c_void_p,
            ctypes.c_int,
            samples,
            ctypes.c_char_p,
            ctypes.c_int,
        ]

    def decode(self, amr):
        decoder = ctypes.c_void_p(self.library.Decoder_Interface_init())
        frame = (ctypes.c_short * SAMPLES_PER_FRAME)()
        decoded, at = [], len(AMR_HEADER)
        while at < len(amr):
            end = at + 1 + AMR_FRAME_BYTES[(amr[at] >> 3) & 15]
            if end > len(amr):
                break
            self.library.Decoder_Interface_Decode(decoder, amr[at:end], frame, 0)
            decoded.extend(frame)
            at = end
        return decoded

    def encode(self, samples, rate):
        encoder = ctypes.c_void_p(self.library.Encoder_Interface_init(0))
        packed = ctypes.create_string_buffer(64)
        amr = bytearray(AMR_HEADER)
        for start in range(0, len(samples), SAMPLES_PER_FRAME):
            frame = (ctypes.c_short * SAMPLES_PER_FRAME)(*samples[start : start + SAMPLES_PER_FRAME])
            size = self.library.Encoder_Interface_Encode(encoder, rate, frame, packed, 0)
            amr += packed.raw[:size]
        return amr


def speech_like_sound(numbers):
    samples, phase = [], 0.0
    for i in range(2 * SAMPLES_PER_SECOND):
        phase += (90 + 160 * abs(math.sin(i / 5000))) / SAMPLES_PER_SECOND
        buzz = sum(
            math.sin(2 * math.pi * phase * harmonic) / harmonic * (1.5 if 400 < harmonic * 130 < 900 else 1)
            for harmonic in range(1, 14)
        )
        loudness = 3000 * max(0.0, math.sin(i / 900))
        noise = numbers.gauss(0, 200 + 900 * (i // 4000 % 2))
        samples.append(max(-32768, min(32767, int(loudness * buzz + noise))))
    return samples


def chunk(name, data):
    return name + struct.pack(">I", len(data)) + data


def smaf_file(track):
    contents = chunk(b"CNTI", bytes(5))
    checksum = b"\0\0"
    return chunk(b"MMMD", contents + track + checksum)


def smaf_tune():
    return smaf_file(chunk(b"MTR\x01", bytes([0, 0, 2, 2, 0, 0]) + chunk(b"Mtsq", TUNE)))


def smaf_recording(numbers):
    sequence = chunk(b"Atsq", bytes([0, 1, 125, 255, 0, 0, 0, 0, 0]))
    recording = chunk(b"Awa\x01", bytes(numbers.randrange(256) for _ in range(RECORDING_BYTES)))
    return smaf_file(chunk(b"ATR\0", bytes([0, 0, 0x11, 0, 2, 2]) + sequence + recording))


def write_samples(open_core, folder):
    numbers = random.Random(1)
    speech = speech_like_sound(numbers)
    sounds = {f"rate{rate}.amr": open_core.encode(speech, rate) for rate in range(8)}
    sounds["tune.mmf"] = smaf_tune()
    sounds["recording.mmf"] = smaf_recording(numbers)
    for name, data in sounds.items():
        (folder / name).write_bytes(data)
    return [folder / name for name in sounds]
