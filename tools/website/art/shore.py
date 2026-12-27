import json

import numpy as np
from dots import (
    drawn_part,
    parse_folders,
    read_picture,
    resize,
    save_lossless,
    shrink_drawn,
    tone_curve,
    tones_in_red_and_drawn_in_green,
)
from PIL import Image

WIDTH, HEIGHT = 880, 330
HORIZON = 260
GROUND_OF_SHELTER = 291
BUS_STOP = 590
SUN_X, SUN_Y, SUN_RADIUS = 597, 216, 56
GREYS = np.array([23, 44, 64, 106, 146, 190, 236], float)
SUN_COLOUR = np.array([190, 92, 86], float)
BAYER_4X4 = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]])
BAYER_8X8 = np.block([[BAYER_4X4 * 4, BAYER_4X4 * 4 + 2], [BAYER_4X4 * 4 + 3, BAYER_4X4 * 4 + 1]])
THRESHOLDS = (BAYER_8X8 + 0.5) / 64
HILLS_HEIGHT = 19
BEACH_HEIGHT = 58
HALF_OF_GRASS = (0, 430, 640, 1024)
TUFTS = [(262, 0.12), (290, 0.08), (110, 0.16), (742, 0.16), (716, 0.1), (WIDTH - 30, 0.2)]
rows_of_scene, columns_of_scene = np.mgrid[0:HEIGHT, 0:WIDTH].astype(float)


def blur(values, radius):
    offsets = np.arange(-3 * radius, 3 * radius + 1)
    kernel = np.exp(-(offsets**2) / (2 * radius * radius))
    kernel /= kernel.sum()
    padded = np.pad(values, 3 * radius, "edge")
    for axis in (0, 1):
        padded = np.apply_along_axis(lambda line: np.convolve(line, kernel, "valid"), axis, padded)
    return padded


def scaled_size(picture, scale):
    return max(1, round(picture.shape[1] * scale)), max(1, round(picture.shape[0] * scale))


def filling_piece(path, scale):
    picture = read_picture(path).mean(-1)
    return shrink_drawn(picture, np.ones(picture.shape), scaled_size(picture, scale))[0]


def cut_out(path, scale, box=None, flip=False):
    picture = read_picture(path, box, flip)
    drawn = drawn_part(picture, 0.28)
    green = np.where(drawn > 0, picture[..., 1], 0)
    return shrink_drawn(green, drawn, scaled_size(picture, scale))


class Layer:
    def __init__(self):
        self.tones = np.zeros((HEIGHT, WIDTH))
        self.drawn = np.zeros((HEIGHT, WIDTH))

    def place(self, piece, left, top, tone, least_drawn=0.5):
        tones, part = piece
        height, width = tones.shape
        left, top = round(left), round(top)
        first_column, last_column = max(left, 0), min(left + width, WIDTH)
        first_row, last_row = max(top, 0), min(top + height, HEIGHT)
        if last_column <= first_column or last_row <= first_row:
            return
        in_piece = np.s_[first_row - top : last_row - top, first_column - left : last_column - left]
        in_scene = np.s_[first_row:last_row, first_column:last_column]
        is_drawn = part[in_piece] > least_drawn
        self.tones[in_scene][is_drawn] = tone(tones)[in_piece][is_drawn]
        self.drawn[in_scene][is_drawn] = 1


def draw_sky(pieces):
    clouds = filling_piece(pieces / "sky.png", 0.6)[-HORIZON:, :WIDTH]
    clouds = np.pad(clouds, ((0, HEIGHT - clouds.shape[0]), (0, 0)), "edge")
    contrast = 1 + (np.clip(clouds / np.maximum(blur(clouds, 9), 0.02), 0.4, 1.3) - 1) * 1.5
    from_sun = np.hypot((columns_of_scene - SUN_X) / 1.7, rows_of_scene - (SUN_Y + 24))
    near_horizon = np.clip(1 - (HORIZON - rows_of_scene) / 100, 0, 1)
    light = np.clip(
        np.exp(-((from_sun / 62) ** 2)) * 0.62
        + np.exp(-((from_sun / 105) ** 2)) * 0.22
        + near_horizon**2.2 * 0.66
        - 0.03,
        0,
        0.9,
    )
    dark_behind_words = np.clip((rows_of_scene - 112) / 80, 0, 1) ** 1.5
    layer = Layer()
    layer.tones = np.clip(light * contrast * dark_behind_words, 0, 1)
    layer.drawn[:] = 1
    return layer


def draw_hills(pieces):
    size = WIDTH, HILLS_HEIGHT
    hills = [resize(np.roll(part, 150, 1), size) for part in cut_out(pieces / "hills.png", 0.42, (0, 560, 1536, 1000))]
    layer = Layer()
    layer.place(hills, 0, HORIZON - HILLS_HEIGHT + 1, tone_curve(0.04, 0.4, 1.5))
    layer.drawn[HORIZON:] = 0
    return layer


def draw_sea(pieces):
    height = GROUND_OF_SHELTER + 8 - HORIZON
    water = filling_piece(pieces / "sea.png", 0.5)
    brightest = round(water.shape[1] * 0.565)
    missing_left = max(0, SUN_X - brightest)
    missing_right = max(0, WIDTH - SUN_X - water.shape[1] + brightest)
    water = np.pad(water, ((0, 0), (missing_left, missing_right)), "reflect")
    water = water[:, max(0, brightest - SUN_X) :][:, :WIDTH]
    water = resize(water[: height * 5], (WIDTH, height))
    under_sun = np.exp(-((np.abs(columns_of_scene[:height] - SUN_X) / 120) ** 2))
    nearness = np.linspace(0, 1, height)[:, None]
    glitter = np.clip(water - 0.16, 0, 1) * (1.1 + under_sun * 1.6)
    layer = Layer()
    layer.tones[HORIZON : HORIZON + height] = glitter + (0.12 + 0.5 * under_sun) * (1 - nearness * 0.6)
    layer.drawn[HORIZON:] = 1
    return layer


def draw_bus_stop(pieces):
    from_sun = np.abs(np.arange(WIDTH) - SUN_X)
    under_sun = np.exp(-((from_sun / 190) ** 2))[None, :]

    def tones_of_beach(tones):
        return np.clip((tones - 0.28) * 1.9, 0, 1) ** 1.3 * (0.62 + 0.5 * under_sun)

    def tones_of_person(tones):
        return np.where(tones > 0.8, 1.0, np.clip(tones, 0, 1) ** 1.9 * 0.6)

    size = WIDTH, BEACH_HEIGHT
    beach = [resize(part, size) for part in cut_out(pieces / "beach.png", 0.4167, (0, 610, 1536, 1024))]
    person = cut_out(pieces / "person.png", 0.073, (430, 100, 1010, 920))
    layer = Layer()
    layer.place(beach, 0, 277, tones_of_beach)
    layer.drawn[300:] = 1
    shelter = cut_out(pieces / "shelter.png", 0.125)
    layer.place(shelter, BUS_STOP - 76, GROUND_OF_SHELTER - 116, tone_curve(0.0, 0.42, 2.6), 0.45)
    layer.place(person, BUS_STOP - 34, GROUND_OF_SHELTER - person[0].shape[0] + 1, tones_of_person)
    return layer


def draw_front(pieces):
    layer = Layer()
    tone = tone_curve(0.0, 0.3, 2)
    scale = 0.165
    layer.place(cut_out(pieces / "palm-tall.png", scale), 698, GROUND_OF_SHELTER + 14 - 985 * scale, tone, 0.42)
    scale = 0.09
    palm = cut_out(pieces / "palm.png", scale, flip=True)
    layer.place(palm, 250, GROUND_OF_SHELTER + 5 - 940 * scale, tone, 0.42)
    for middle, scale in TUFTS:
        for is_left_half in (False, True):
            half = cut_out(pieces / "grass.png", scale, HALF_OF_GRASS, flip=is_left_half)
            height, width = half[0].shape
            layer.place(half, middle - width + 1 if is_left_half else middle, HEIGHT + 3 - height, tone, 0.4)
    return layer


def dither(tones):
    steps = len(GREYS) - 1
    thresholds = np.tile(THRESHOLDS, (HEIGHT // 8 + 1, WIDTH // 8 + 1))[:HEIGHT, :WIDTH]
    levels = np.clip(np.floor(np.clip(tones, 0, 1) * steps + thresholds), 0, steps).astype(int)
    return np.repeat(GREYS[levels][..., None], 3, -1)


def main():
    folders = parse_folders(
        "Makes day.webp and day.png, the first screen of the landing page, and prints the table of its layers "
        "for web/src/landing/hero/hero-scene.ts: row in the sheet, row in the scene, height."
    )
    drawings = {"sky": draw_sky, "hills": draw_hills, "sea": draw_sea, "stop": draw_bus_stop, "front": draw_front}
    layers = {name: draw(folders.pieces / "shore") for name, draw in drawings.items()}
    sheet, table, sheet_height = [], {}, 0
    scene = np.zeros((HEIGHT, WIDTH))
    in_sun = np.hypot(columns_of_scene - SUN_X, rows_of_scene - SUN_Y) < SUN_RADIUS
    for name, layer in layers.items():
        drawn_rows = np.where(layer.drawn.max(1) > 0)[0]
        first, last = int(drawn_rows[0]), int(drawn_rows[-1]) + 1
        sheet.append(tones_in_red_and_drawn_in_green(layer.tones[first:last], layer.drawn[first:last], WIDTH))
        table[name] = [sheet_height, first, last - first]
        sheet_height += last - first
        scene = np.where(layer.drawn > 0, layer.tones, scene)
        if name != "sky":
            in_sun &= layer.drawn == 0
    save_lossless(sheet, folders.out / "day.webp")
    picture = dither(scene)
    picture[in_sun] = SUN_COLOUR
    still = Image.fromarray(picture.astype("uint8")).quantize(16, dither=Image.NONE)
    still.save(folders.out / "day.png", optimize=True)
    print(json.dumps(table))


if __name__ == "__main__":
    main()
