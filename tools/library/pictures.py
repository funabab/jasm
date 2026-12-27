import concurrent.futures as cf
import json
import os
import subprocess
import tempfile
import threading
import time
from pathlib import Path

import numpy as np
import packs
from files import HERE, ROOT, hex_checksum, read_json, step_arguments
from inspector import Inspector, width_and_height
from PIL import Image

PICTURES = ROOT / "web/pictures"
DRAWING = ["node", str(HERE / "share-pictures.ts")]
LOWEST_SCORE = 0.02
COLOURS = 128
GREYS_OF_WORDS = [(level, level, level) for level in (*range(23, 231, 15), 142, 230)]
COLOURS_OF_MARK = [(190, 92, 86), (240, 230, 228), (130, 60, 56), (84, 42, 40)]
KEPT_COLOURS = GREYS_OF_WORDS + COLOURS_OF_MARK
AREA_OF_GAME = (400, 0, 1200, 630)
UPRIGHT = {"ccw": Image.Transpose.ROTATE_90, "cw": Image.Transpose.ROTATE_270}


def as_number(rgb):
    return rgb[..., 0] << 16 | rgb[..., 1] << 8 | rgb[..., 2]


def palette_for(image):
    colours_of_game = COLOURS - len(KEPT_COLOURS)
    sample = image.crop(AREA_OF_GAME).quantize(colours_of_game, Image.Quantize.MEDIANCUT).getpalette()
    kept = [level for colour in KEPT_COLOURS for level in colour]
    palette = Image.new("P", (1, 1))
    palette.putpalette((kept + sample[: colours_of_game * 3] + kept[:3] * 256)[: 256 * 3])
    return palette


def reduce_colours(image):
    palette = palette_for(image)
    indexes = np.array(image.quantize(palette=palette, dither=Image.Dither.NONE))
    indexes[indexes >= COLOURS] = 0
    pixels = as_number(np.array(image).astype(np.uint32))
    for index, colour in enumerate(np.array(KEPT_COLOURS)):
        indexes[pixels == as_number(colour)] = index
    reduced = Image.fromarray(indexes, "P")
    reduced.putpalette(palette.getpalette()[: COLOURS * 3])
    return reduced


def save_reduced(drawn):
    finished = PICTURES / drawn.name
    unfinished = finished.with_suffix(".part")
    with Image.open(drawn) as image:
        reduce_colours(image.convert("RGB")).save(unfinished, "PNG", optimize=True)
    os.replace(unfinished, finished)
    drawn.unlink()


def has_size(picture, screen):
    with Image.open(picture) as image:
        return list(image.size) == width_and_height(screen)


class Moments:
    def __init__(self, work, inspector):
        self.work = work
        self.inspector = inspector
        self.places = {jar["sha"]: jar["at"] for game in read_json(work.picks) for jar in game["jars"]}
        self.failed = []

    def take(self, game, sha, picture):
        try:
            packs.read_jar(self.work, sha, self.places[sha])
        except Exception as error:
            return {"bad": repr(error)[:150]}
        way = {key: game[key] for key in ("keys", "until") if key in game}
        return self.inspector.ask(
            "picture",
            self.work.jar(sha),
            game.get("attrs") or {},
            screen=width_and_height(game["screen"]),
            moment=game["still"],
            file=str(picture),
            **way,
        )

    def upright_picture_of(self, game):
        if not game["still"]:
            return None
        sha = hex_checksum(game["sum"])
        moment = "o" if "until" in game else game["still"]
        picture = self.work.moments / f"{sha}-{moment}.png"
        if not picture.exists() or not has_size(picture, game["screen"]):
            result = self.take(game, sha, picture)
            if result.get("bad") or result["rate"] < LOWEST_SCORE:
                self.failed.append((game["title"], result))
                picture.unlink(missing_ok=True)
                return None
        if "turn" not in game:
            return picture
        upright = picture.with_stem(f"{picture.stem}-{game['turn']}")
        if not upright.exists() or upright.stat().st_mtime < picture.stat().st_mtime:
            with Image.open(picture) as image:
                image.transpose(UPRIGHT[game["turn"]]).save(upright)
        return upright


def drawing_job(game, picture):
    width, height = width_and_height(game["screen"])
    screen = f"{height}x{width}" if "turn" in game else game["screen"]
    job = {"name": game["name"], "title": game["title"], "screen": screen}
    if "maker" in game:
        job["maker"] = game["maker"]
    if picture:
        job["picture"] = str(picture)
    return job


def main():
    arguments = step_arguments("Draws the pictures of the games for shared links into web/pictures.", timed=True)
    work = arguments.work
    os.nice(5)
    PICTURES.mkdir(exist_ok=True)
    work.moments.mkdir(exist_ok=True)
    missing = subprocess.run([*DRAWING, "list", PICTURES], stdout=subprocess.PIPE, check=True)
    games = [json.loads(line) for line in missing.stdout.splitlines()]
    print(len(games), "pictures to make", flush=True)
    began = time.time()
    lock = threading.Lock()
    failed_drawings = []
    saved = []
    with (
        tempfile.TemporaryDirectory() as folder,
        Inspector() as inspector,
        subprocess.Popen(
            [*DRAWING, "draw", folder], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
        ) as drawing,
        cf.ThreadPoolExecutor(1) as feeder,
        cf.ThreadPoolExecutor(3) as savers,
    ):
        moments = Moments(work, inspector)

        def ask_for_drawing(game):
            if time.time() > arguments.deadline:
                return
            job = drawing_job(game, moments.upright_picture_of(game))
            with lock:
                drawing.stdin.write(json.dumps(job) + "\n")
                drawing.stdin.flush()

        def ask_for_all():
            try:
                with cf.ThreadPoolExecutor(arguments.jobs) as pool:
                    for _ in pool.map(ask_for_drawing, games):
                        pass
            finally:
                drawing.stdin.close()

        asking = feeder.submit(ask_for_all)
        for line in drawing.stdout:
            drawn = json.loads(line)
            if "bad" in drawn:
                failed_drawings.append(drawn)
                continue
            saved.append(savers.submit(save_reduced, Path(folder) / f"{drawn['name']}.png"))
            if len(saved) % 500 == 0:
                print(len(saved), round(time.time() - began), "s", flush=True)
        asking.result()
        for saving in saved:
            saving.result()
    print(len(saved), "made in", round(time.time() - began), "s")
    print(len(moments.failed), "show the painted cover although a moment was known:", moments.failed[:12])
    if failed_drawings:
        print(len(failed_drawings), "could not be drawn:", failed_drawings[:12])


if __name__ == "__main__":
    main()
