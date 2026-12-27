import hashlib
import re
import resource
import signal
import subprocess

FIRE, LEFT_SOFT, RIGHT_SOFT = "-5", "-6", "-7"
UP, DOWN, LEFT, RIGHT = "-1", "-2", "-3", "-4"
KEY_ORDERS = [
    [FIRE, LEFT_SOFT, "53", FIRE, RIGHT_SOFT, DOWN],
    [FIRE, LEFT_SOFT, "53", FIRE, DOWN, LEFT_SOFT],
    [FIRE, RIGHT_SOFT, "53", FIRE, DOWN],
    [FIRE, "53", DOWN, FIRE, "49", RIGHT],
    [DOWN, FIRE, DOWN, LEFT_SOFT, "53", "48"],
    [LEFT_SOFT, LEFT_SOFT, FIRE, UP, LEFT_SOFT, "42", "35"],
    [UP, "52", "55", "50", FIRE, RIGHT_SOFT, "54", "56", LEFT_SOFT],
]
PLAYING_KEYS = [RIGHT, FIRE, UP, LEFT, "53"]
GAME_MS = 40000
PICTURE_EVERY_MS = 2000
PLAYED = re.compile(r"^(\d+)x(\d+) (\d+) ms played in (\d+) ms, (\d+) frames", re.M)
PROCESSOR_SECONDS = 18


def key_script(milliseconds, menu_keys, starts_late):
    time, keys, count = 9000 if starts_late else 3000, [], 0
    while time < milliseconds * 0.6:
        keys.append(f"{time}:{menu_keys[count % len(menu_keys)]}")
        count += 1
        time += 1100
    while time < milliseconds:
        key = PLAYING_KEYS[count % len(PLAYING_KEYS)]
        keys += [f"{time}:d{key}", f"{time + 500}:u{key}"]
        count += 1
        time += 650
    return " ".join(keys)


def run_for_seconds(seconds):
    return lambda command: subprocess.run(command, capture_output=True, timeout=seconds)


def run_with_processor_limit(command):
    def limit():
        resource.setrlimit(resource.RLIMIT_CPU, (PROCESSOR_SECONDS, PROCESSOR_SECONDS + 2))

    done = subprocess.run(command, preexec_fn=limit, capture_output=True, timeout=240)
    if done.returncode in (-signal.SIGXCPU, -signal.SIGKILL):
        raise subprocess.TimeoutExpired(command, PROCESSOR_SECONDS, done.stdout, done.stderr)
    return done


def count_colors(picture):
    return len({picture[at : at + 4] for at in range(0, len(picture), 52)})


def richest_late_picture(pictures):
    best, best_score = None, 0
    for index, picture in enumerate(pictures):
        score = count_colors(picture) * (1 + index / len(pictures))
        if (index >= 3 or len(pictures) < 6) and score > best_score:
            best, best_score = picture, score
    return best, round(best_score)


def attribute_options(folder, name, attributes, descriptor=None):
    if not attributes:
        return ["--attrs", str(descriptor)] if descriptor else []
    joined = folder / f"{name}.jad"
    lines = "".join(f"{key}: {value}\n" for key, value in attributes.items())
    joined.write_bytes((descriptor.read_bytes() if descriptor else b"") + b"\n" + lines.encode())
    return ["--attrs", str(joined)]


def play_once(run, player, jar, keys, options, folder, milliseconds=GAME_MS):
    frames = folder / hashlib.md5(str(jar).encode()).hexdigest()
    command = [str(player), str(jar), "--ms", str(milliseconds), "--keys", keys]
    command += ["--every", str(PICTURE_EVERY_MS), "--frames", str(frames), *options]
    try:
        done = run(command)
        code, output = done.returncode, done.stderr
    except subprocess.TimeoutExpired as late:
        code, output = "timeout", late.stderr or b""
    text = output.decode("utf8", "replace")
    result = {"code": code}
    frame_size = 0
    if played := PLAYED.search(text):
        width, height, at, spent, count = map(int, played.groups())
        result.update(w=width, h=height, at=at, spent=spent, frames=count)
        frame_size = width * height * 4
    result["log"] = [line[:300] for line in text.split("\n") if line.strip() and "ms played" not in line][-40:]
    picture = None
    if frames.exists():
        data = frames.read_bytes()
        frames.unlink()
        starts = range(0, len(data) - frame_size + 1, frame_size) if frame_size else ()
        pictures = [data[start : start + frame_size] for start in starts]
        result["views"] = len(set(pictures))
        picture, result["colors"] = richest_late_picture(pictures)
    return result, picture


def verdict(result):
    views = result.get("views", 0)
    if result["code"] == "timeout":
        return "timeout"
    if re.search(r"(^| )fault: ", " ".join(result["log"])):
        return "fault"
    if result["code"]:
        return "crash"
    if views <= 1 or result.get("colors", 0) < 4:
        return "blank"
    return "still" if views < 4 else "plays"


def rank(result):
    return (
        verdict(result) == "plays",
        result["code"] == 0,
        result.get("views", 0),
        result.get("at", 0),
        result.get("colors", 0),
    )
