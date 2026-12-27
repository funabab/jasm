import json

import numpy as np
from dots import (
    drawn_part,
    parse_folders,
    read_picture,
    save_lossless,
    shrink_drawn,
    tone_curve,
    tones_in_red_and_drawn_in_green,
)
from PIL import Image

WALL_SCALE, BOARD_SCALE, RIDER_SCALE = 0.36, 0.17, 0.3
PANEL_WIDTH, PANEL_HEIGHT = 84, 95
WINDOW_THAT_REPEATS = (512, 70, 1021, 1024)
VERGE_HEIGHT = 26
SOLID_GROUND_OF_VERGE = 5
GAMES_CUT_FROM_THEIR_TOP = {2, 5}
LAYOUT = {
    "height": 262,
    "seaTop": 150,
    "roadTop": 204,
    "boardSink": 12,
    "moon": [104, 46],
    "lampTop": 40,
    "wallFromSeat": [-104, 0],
    "riderFromSeat": [-70, 52],
}


def tones_of_rider(tones):
    return np.where(tones > 0.86, 1, np.clip(tones, 0, 1) ** 1.25 * 0.95)


def tones_of_lamp(tones):
    return np.where(tones > 0.75, 1, tones * 0.5)


def tones_of_town(tones):
    return np.where(tones > 0.6, 0.75, tones * 0.7)


def scaled_size(picture, scale):
    return round(picture.shape[1] * scale), round(picture.shape[0] * scale)


def without_empty_rows(tones, drawn):
    rows = np.where(drawn.any(1))[0]
    return tones[rows[0] : rows[-1] + 1], drawn[rows[0] : rows[-1] + 1]


def without_empty_edges(tones, drawn):
    tones, drawn = without_empty_rows(tones, drawn)
    columns = np.where(drawn.any(0))[0]
    return tones[:, columns[0] : columns[-1] + 1], drawn[:, columns[0] : columns[-1] + 1]


def cut_out(path, scale, tone, box=None, flip=False, least_drawn=0.5):
    picture = read_picture(path, box, flip)
    drawn = drawn_part(picture, 0.2)
    tones, part = shrink_drawn(picture.mean(-1), drawn, scaled_size(picture, scale))
    return np.clip(tone(tones), 0, 1), part > least_drawn


def cut_verge(path):
    left_half = (0, 430, 640, 1024)
    tones, drawn = without_empty_edges(*cut_out(path, 0.1, tone_curve(0, 0.25, 2), box=left_half, least_drawn=0.4))
    tones = np.hstack([tones[:, ::-1], tones])[-VERGE_HEIGHT:]
    drawn = np.hstack([drawn[:, ::-1], drawn])[-VERGE_HEIGHT:]
    drawn[-SOLID_GROUND_OF_VERGE:] = True
    return tones, drawn


def cut_all_pieces(pieces):
    ride, shore = pieces / "ride", pieces / "shore"
    palm_tones = tone_curve(0, 0.3, 2)
    wall = cut_out(ride / "wall.png", WALL_SCALE, tone_curve(0.0, 1.0, 1.25), box=WINDOW_THAT_REPEATS)
    board = cut_out(ride / "billboard.png", BOARD_SCALE, tone_curve(0.02, 0.5, 1.3))
    tall_palm = cut_out(shore / "palm-tall.png", 0.19, palm_tones, least_drawn=0.42)
    palm = cut_out(shore / "palm.png", 0.15, palm_tones, flip=True, least_drawn=0.42)
    return {
        "wall": without_empty_edges(*wall),
        "rider": without_empty_edges(*cut_out(ride / "rider.png", RIDER_SCALE, tones_of_rider)),
        "board": without_empty_edges(*board),
        "palm": without_empty_edges(*tall_palm),
        "palm2": without_empty_edges(*palm),
        "lamp": without_empty_edges(*cut_out(ride / "lamp.png", 0.24, tones_of_lamp, least_drawn=0.35)),
        "town": without_empty_rows(*cut_out(ride / "town.png", 0.3, tones_of_town)),
        "verge": cut_verge(shore / "grass.png"),
    }


def save_pieces(pieces, path):
    widest = max(tones.shape[1] for tones, _ in pieces.values())
    places, rows, top = {}, [], 0
    for name, (tones, drawn) in pieces.items():
        height, width = tones.shape
        rows.append(tones_in_red_and_drawn_in_green(tones, drawn, widest))
        places[name] = [0, top, width, height]
        top += height
    save_lossless(rows, path)
    return places


def save_boards(games, path):
    pictures = sorted(games.iterdir(), key=lambda picture: int(picture.stem))
    sheet = Image.new("RGB", (PANEL_WIDTH * len(pictures), PANEL_HEIGHT))
    for index, picture in enumerate(pictures):
        frame = Image.open(picture).convert("RGB")
        width, height = frame.size
        shown = min(height, round(width * PANEL_HEIGHT / PANEL_WIDTH))
        top = 0 if index in GAMES_CUT_FROM_THEIR_TOP else (height - shown) // 2
        panel = frame.crop((0, top, width, top + shown)).resize((PANEL_WIDTH, PANEL_HEIGHT), Image.BOX)
        sheet.paste(panel, (index * PANEL_WIDTH, 0))
    sheet.save(path, quality=92, method=6)


def place_of_panel(billboard):
    white_rows, white_columns = np.where(np.asarray(Image.open(billboard).convert("L")) > 240)
    drawn_rows, drawn_columns = np.where(drawn_part(read_picture(billboard), 0.2))
    left = np.percentile(white_columns, 0.5) - drawn_columns.min()
    top = np.percentile(white_rows, 0.5) - drawn_rows.min()
    return [round(left * BOARD_SCALE), round(top * BOARD_SCALE)]


def main():
    folders = parse_folders(
        "Makes ride.webp, boards.webp and ride-layout.ts, the bus ride above the landing page's last lines."
    )
    layout = {
        "pieces": save_pieces(cut_all_pieces(folders.pieces), folders.out / "ride.webp"),
        "panelSize": [PANEL_WIDTH, PANEL_HEIGHT],
        "panelInBoard": place_of_panel(folders.pieces / "ride/billboard.png"),
        **LAYOUT,
    }
    save_boards(folders.pieces / "games", folders.out / "boards.webp")
    (folders.out / "ride-layout.ts").write_text(
        f"// Written by tools/website/art/ride.py.\nexport const RIDE_LAYOUT = {json.dumps(layout)} as const;\n"
    )


if __name__ == "__main__":
    main()
