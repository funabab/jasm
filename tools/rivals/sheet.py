#!/usr/bin/env python3
import argparse
from pathlib import Path

from PIL import Image, ImageDraw

WIDTH, HEIGHT = 124, 168
COLUMN_WIDTH = 2 * WIDTH + 10
TITLE_HEIGHT = 16
HEAD_HEIGHT = 14
ROW_HEIGHT = HEIGHT + TITLE_HEIGHT
SHOWN_PICTURES = (2, 3)


def draw_sheet(pictures, emulators, games, first_number):
    sheet = Image.new("RGB", (len(emulators) * COLUMN_WIDTH, len(games) * ROW_HEIGHT + HEAD_HEIGHT), "#333")
    draw = ImageDraw.Draw(sheet)
    for column, emulator in enumerate(emulators):
        draw.text((column * COLUMN_WIDTH + 4, 1), emulator, fill="#fc8")
    for row, game in enumerate(games):
        top = HEAD_HEIGHT + row * ROW_HEIGHT
        draw.text((4, top + 2), f"{first_number + row} {game}", fill="#fff")
        for column, emulator in enumerate(emulators):
            for place, number in enumerate(SHOWN_PICTURES):
                try:
                    picture = Image.open(pictures / emulator / f"{game}-{number}.png").convert("RGB")
                except OSError:
                    continue
                picture.thumbnail((WIDTH, HEIGHT))
                sheet.paste(picture, (column * COLUMN_WIDTH + place * (WIDTH + 2), top + TITLE_HEIGHT))
    return sheet


def main():
    parser = argparse.ArgumentParser(
        description="Puts the pictures of compat.ts side by side, a row for each game and a column for each"
        " emulator: after two thirds and after all of the time. Needs Pillow."
    )
    parser.add_argument("pictures", type=Path, metavar="OUTDIR", help="the OUTDIR of compat.ts")
    parser.add_argument("games", type=Path, metavar="GAMES.txt", help="the list compat.ts was given")
    parser.add_argument("prefix", metavar="PREFIX", help="the sheets are PREFIX1.png, PREFIX2.png, ...")
    parser.add_argument("emulators", nargs="+", metavar="ID", help="jasm, j2meweb, ...")
    parser.add_argument("--rows", type=int, default=10)
    options = parser.parse_args()
    lines = [line.strip() for line in options.games.read_text().splitlines() if line.strip()]
    games = [Path(line.split(" ", 1)[1]).name[: -len(".jar")] for line in lines]
    for first in range(0, len(games), options.rows):
        sheet = draw_sheet(options.pictures, options.emulators, games[first : first + options.rows], first + 1)
        sheet.save(f"{options.prefix}{first // options.rows + 1}.png")


if __name__ == "__main__":
    main()
