import { AT_REST, clamp } from './pen.ts';
import type { FeatureDrawing, Pen } from './pen.ts';

const FILES = [
  { x: 33, y: 13, fallsAt: 4, isInFront: false },
  { x: 61, y: 15, fallsAt: 15, isInFront: false },
  { x: 47, y: 5, fallsAt: 27, isInFront: true },
];
const FALL_STEPS = 9;
const FOLDER_IS_DOWN_STEPS = 3;
const FILE_WIDTH = 27;
const FILE_HEIGHT = 36;
const DOG_EAR = 8;
const PAPER_EDGE = '#e0e0e0';
const NAME_COLOUR = '#a8433d';
const FOLDER_EDGE = '#7a7a7a';

const { max, min, sin, PI } = Math;

function heightAboveFolder(step: number, fallsAt: number): number {
  if (step === AT_REST) return 0;
  const fallen = (step - fallsAt) / FALL_STEPS;
  if (fallen <= 0) return 80;
  const bounce = 5 * sin(clamp((fallen - 1) / 0.5) * PI);
  return fallen < 1 ? 60 * (1 - fallen * fallen) : max(0, bounce);
}

function drawFile(pen: Pen, x: number, y: number, isInFront: boolean): void {
  pen.box(x, y, FILE_WIDTH, FILE_HEIGHT, (i, j, column, row) => {
    const beyondDogEar = column - row - (FILE_WIDTH - DOG_EAR);
    if (beyondDogEar > 0) return;
    const isEdge = beyondDogEar === 0 || column === 0 || row === 0;
    const isFold = beyondDogEar > -DOG_EAR + 3 && column > FILE_WIDTH - DOG_EAR && row < DOG_EAR - 1;
    if (isEdge) pen.paint(i, j, PAPER_EDGE);
    else if (isFold) pen.paintLight(i, j, 2.3);
    else pen.paintLight(i, j, (isInFront ? 3.9 : 2.9) - row * 0.02);
  });
  if (isInFront) pen.text('JAR', x + 3, y + 11, NAME_COLOUR, 2);
}

function drawFolderBack(pen: Pen): void {
  pen.body({
    centreX: 43,
    centreY: 29,
    halfWidth: 14,
    halfHeight: 9,
    corner: 3,
    brightness: 2,
    darkeningPerRow: 0.05,
  });
  pen.box(29, 25, 63, 40, (x, y, _, row) => pen.paintGrey(x, y, 1.4 - row * 0.02));
}

function drawFolderFront(pen: Pen, pushedDown: number): void {
  const width = 69;
  const height = 30 - pushedDown;
  pen.box(26, 38 + pushedDown, width, height, (x, y, column, row) => {
    const fromCorner = min(column, width - 1 - column) + min(row, height - 1 - row);
    if (fromCorner < 2) return;
    const isEdge = row === 0 || (fromCorner === 2 && row < 3);
    if (isEdge) pen.paint(x, y, FOLDER_EDGE);
    else pen.paintGrey(x, y, 3.5 - row * 0.06);
  });
}

export const ownFiles: FeatureDrawing = {
  steps: 52,
  draw(pen, step) {
    const isFileLanding = FILES.some(({ fallsAt }) => {
      const sinceLanding = step - fallsAt - FALL_STEPS;
      return sinceLanding >= 0 && sinceLanding < FOLDER_IS_DOWN_STEPS;
    });
    drawFolderBack(pen);
    for (const { x, y, fallsAt, isInFront } of FILES) drawFile(pen, x, y - heightAboveFolder(step, fallsAt), isInFront);
    drawFolderFront(pen, isFileLanding ? 2 : 0);
  },
};
