import { FACES, textWidth } from './cover-fonts.ts';
import { paintText } from './cover-title-painting.ts';
import type { Box, CoverPainter } from './cover-painter.ts';

export interface Enamel {
  ground: string;
  light: string;
  trim: string;
  letters: string;
  shade: string;
}
interface CoverTask {
  painter: CoverPainter;
  enamel: Enamel;
  title: string;
  random: () => number;
  scoreOfTitleIn: (box: Box) => number | null;
}
interface PaintedDesign {
  titleBox: Box;
  leavesRoomForOrnaments: boolean;
}

const HALF_TURN = Math.PI;
const { round, floor, abs, min, max } = Math;

const randomInteger = (random: () => number, least: number, most: number) =>
  least + floor(random() * (most - least + 1));

function rays({ painter, enamel: { light, trim } }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  const cx = round(w / 2);
  const cy = round(h / 2);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const ray = Math.atan2(y - cy, x - cx) * 5.1;
      if (ray - floor(ray) < 0.45) painter.dot(x, y, light);
    }
  painter.rect(4, 8, 1, h - 16, trim);
  painter.rect(w - 5, 8, 1, h - 16, trim);
  painter.rect(8, 4, w - 16, 1, trim);
  painter.rect(8, h - 5, w - 16, 1, trim);
  return { titleBox: { x: 12, y: 12, w: w - 24, h: h - 24 }, leavesRoomForOrnaments: true };
}

function sunrise({ painter, enamel: { ground, light, trim, shade }, scoreOfTitleIn }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  const cx = round(w / 2);
  const horizon = round(h * 0.6);
  for (let y = 0; y < horizon; y++)
    for (let x = 0; x < w; x++) {
      const ray = Math.atan2(horizon - y, x - cx) * 7;
      if (ray - floor(ray) < 0.5) painter.dot(x, y, light);
    }
  const sunRadius = round(min(w, h) * 0.16);
  const sunbeams = 14;
  for (let i = 0; i < sunbeams; i++) {
    const angle = (HALF_TURN * (i + 0.5)) / sunbeams;
    const tipX = round(cx - Math.cos(angle) * sunRadius * 1.9);
    const tipY = round(horizon - Math.sin(angle) * sunRadius * 1.9);
    painter.line(cx, horizon, tipX, tipY, light);
  }
  painter.disc(cx, horizon, sunRadius + 2, light);
  painter.disc(cx, horizon, sunRadius, trim);
  painter.rect(0, horizon, w, h - horizon, shade);
  for (let y = horizon + 4; y < h; y += 5)
    painter.rect(round((y - horizon) * 0.8), y, w - round((y - horizon) * 1.6), 1, ground);
  painter.rect(0, horizon, w, 2, trim);
  const sky = { x: 10, y: 8, w: w - 20, h: round(horizon * 0.62) };
  const land = { x: 10, y: horizon + 6, w: w - 20, h: h - horizon - 12 };
  const skyScore = scoreOfTitleIn(sky);
  const landScore = scoreOfTitleIn(land);
  const isBetterOnLand = landScore !== null && (skyScore === null || landScore > skyScore * 1.2);
  return { titleBox: isBetterOnLand ? land : sky, leavesRoomForOrnaments: false };
}

function sash({ painter, enamel: { light, trim } }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  const band = round(min(w, h) * 0.36);
  for (let y = 0; y < h; y++) {
    const left = round((((h - y) * w) / h) * 0.9 - band / 2 + w * 0.05);
    painter.rect(left, y, band, 1, light);
    painter.rect(left - 3, y, 2, 1, trim);
    painter.rect(left + band + 1, y, 2, 1, trim);
  }
  painter.rect(0, 0, w, 3, trim);
  painter.rect(0, h - 3, w, 3, trim);
  return { titleBox: { x: 9, y: 9, w: w - 18, h: h - 18 }, leavesRoomForOrnaments: true };
}

function roundel({ painter, enamel: { ground, light, trim, letters, shade }, title }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  const cx = round(w / 2);
  const radius = round(min(w * 0.3, h * 0.24));
  const cy = round(h * 0.07) + radius;
  painter.disc(cx, cy, radius + 2, trim);
  painter.disc(cx, cy, radius, light);
  painter.disc(cx, cy, radius - 4, ground);
  const initial = title.replace(/[^A-Z0-9]/g, '')[0] || 'A';
  const face = FACES[2];
  const scale = max(1, floor((radius * 1.15) / face.height));
  const left = round(cx - (textWidth(face, initial) * scale) / 2);
  const top = round(cy - (face.height * scale) / 2);
  paintText(painter, initial, left, top, scale, face, { fill: letters, shade, shadeDepth: 1 });
  const ruleLength = round(w / 2 - radius - 12);
  painter.rect(6, cy, ruleLength, 1, trim);
  painter.rect(9, cy + 3, ruleLength - 3, 1, trim);
  painter.rect(cx + radius + 6, cy, ruleLength, 1, trim);
  painter.rect(cx + radius + 6, cy + 3, ruleLength - 3, 1, trim);
  return {
    titleBox: { x: 10, y: cy + radius + 8, w: w - 20, h: h - cy - radius - 16 },
    leavesRoomForOrnaments: false,
  };
}

function ribbon({ painter, enamel: { light, trim, letters, shade } }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  const cx = round(w / 2);
  const cy = round(h / 2);
  const radius = round(min(w, h) * 0.43);
  painter.disc(cx, cy, radius + 3, trim);
  painter.disc(cx, cy, radius, light);
  for (let i = 0; i < 28; i++) {
    const angle = (i * HALF_TURN) / 14;
    painter.dot(round(cx + Math.cos(angle) * (radius + 6)), round(cy + Math.sin(angle) * (radius + 6)), trim);
  }
  const ribbonHeight = round(h * 0.34);
  const top = round(cy - ribbonHeight / 2);
  painter.rect(2, top + 5, 8, ribbonHeight, shade);
  painter.rect(w - 10, top + 5, 8, ribbonHeight, shade);
  painter.rect(6, top, w - 12, ribbonHeight, trim);
  painter.rect(8, top + 1, w - 16, 1, letters);
  return { titleBox: { x: 12, y: top + 4, w: w - 24, h: ribbonHeight - 8 }, leavesRoomForOrnaments: false };
}

function bands({ painter, enamel: { light, trim } }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  const count = max(3, min(6, round(h / 30)));
  for (let i = 1; i < count; i += 2) painter.rect(0, round((i * h) / count), w, round(h / count), light);
  for (let i = 1; i < count; i++) painter.rect(0, round((i * h) / count), w, 1, trim);
  return { titleBox: { x: 9, y: 9, w: w - 18, h: h - 18 }, leavesRoomForOrnaments: true };
}

function chequer({ painter, enamel: { trim, shade } }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < w; x += 8) {
      const left = y < 4 ? x : x + 4;
      painter.rect(left, y, 4, 4, trim);
      painter.rect(left, h - 8 + y, 4, 4, trim);
    }
  painter.rect(0, 8, w, 1, shade);
  painter.rect(0, h - 9, w, 1, shade);
  painter.notchedFrame(6, 14, w - 12, h - 28, trim);
  return { titleBox: { x: 13, y: 20, w: w - 26, h: h - 40 }, leavesRoomForOrnaments: true };
}

function panel({ painter, enamel: { ground, light, trim } }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  for (let y = 4; y < h; y += 6) for (let x = y % 12 ? 4 : 1; x < w; x += 6) painter.rect(x, y, 2, 2, light);
  const panelHeight = round(h * 0.7);
  const top = round((h - panelHeight) / 2);
  painter.rect(8, top, w - 16, panelHeight, ground);
  painter.rect(8, top, w - 16, 1, trim);
  painter.rect(8, top + panelHeight - 1, w - 16, 1, trim);
  painter.rect(10, top + 3, w - 20, 1, trim);
  painter.rect(10, top + panelHeight - 4, w - 20, 1, trim);
  return { titleBox: { x: 13, y: top + 7, w: w - 26, h: panelHeight - 14 }, leavesRoomForOrnaments: true };
}

function moon({ painter, enamel: { light, trim, letters }, random }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  const radius = round(min(w, h) * 0.13);
  const cx = w - radius - 12;
  const cy = radius + 12;
  for (let x = -radius; x <= radius; x++)
    for (let y = -radius; y <= radius; y++) {
      const isInDisc = x * x + y * y <= radius * radius;
      const isInShadow = (x - radius * 0.5) ** 2 + (y + radius * 0.3) ** 2 <= (radius * 0.9) ** 2;
      if (isInDisc && !isInShadow) painter.dot(cx + x, cy + y, trim);
    }
  for (let i = 0; i < 9; i++)
    painter.star(randomInteger(random, 8, w - 8), randomInteger(random, 6, round(h * 0.3)), letters, light);
  painter.rect(6, h - 7, w - 12, 1, trim);
  painter.rect(6, h - 5, w - 12, 1, trim);
  return { titleBox: { x: 10, y: round(h * 0.3), w: w - 20, h: round(h * 0.62) }, leavesRoomForOrnaments: false };
}

function arrow({ painter, enamel: { trim, shade } }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  const arrowHeight = round(h * 0.44);
  const top = round((h - arrowHeight) / 2);
  const tip = round(arrowHeight * 0.45);
  const cutOfRow = (row: number) => round((tip * abs(row - arrowHeight / 2)) / (arrowHeight / 2));
  for (let row = 0; row < arrowHeight; row++) painter.rect(6, top + row, w - 12 - tip + cutOfRow(row), 1, trim);
  for (let row = 2; row < arrowHeight - 2; row++) painter.rect(8, top + row, w - 18 - tip + cutOfRow(row), 1, shade);
  for (let x = 10; x < w - 10; x += 9) {
    painter.dot(x, top - 6, trim);
    painter.dot(x, top + arrowHeight + 5, trim);
  }
  return { titleBox: { x: 12, y: top + 4, w: w - 26 - tip, h: arrowHeight - 8 }, leavesRoomForOrnaments: true };
}

function waves({ painter, enamel: { light, trim } }: CoverTask): PaintedDesign {
  const { width: w, height: h } = painter;
  for (let wave = 0; wave < 4; wave++)
    for (let x = 0; x < w; x++) {
      const y = h - 10 - wave * 7 + round(Math.sin((x + wave * 5) / 5) * 2);
      painter.rect(x, y, 1, h - y, wave % 2 ? light : trim);
    }
  return { titleBox: { x: 10, y: 10, w: w - 20, h: h - 46 }, leavesRoomForOrnaments: true };
}

const DESIGNS = { rays, sunrise, sash, roundel, ribbon, bands, chequer, panel, moon, arrow, waves };
export type DesignName = keyof typeof DESIGNS;

export const paintDesign = (name: DesignName, task: CoverTask): PaintedDesign => DESIGNS[name](task);
