import { AT_REST, BRIGHT, COLUMNS, RED, ROWS, easeOut } from './pen.ts';
import type { FeatureDrawing, Pen } from './pen.ts';

type Point = readonly [x: number, y: number, z: number];
type Material = 'body' | 'glass' | 'tailLight' | 'headlight' | 'tyre' | 'hub';
type Panel = readonly [material: Material, a: Point, b: Point, c: Point, d: Point];
type Edge = readonly [height: number, z: number, halfWidth: number];
interface Corner {
  x: number;
  y: number;
  nearness: number;
  inSpace: Point;
}

const TURN_STEPS = 74;
const ANGLE_AT_REST = 0.72;
const TILT = 0.42;
const COS_TILT = Math.cos(TILT);
const SIN_TILT = Math.sin(TILT);
const TO_LIGHT: Point = [0.35, 0.86, 0.37];
const CAMERA_DISTANCE = 92;
const ZOOM = 150;
const PIXEL_ASPECT = 1.16;
const CENTRE_HEIGHT = 7;
const DETAIL_LIFT = 0.3;
const TYRE_COLOUR = '#121212';
const WHEEL_SEGMENTS = 10;
const WHEEL_RADIUS = 4.8;
const HUB_RADIUS = 2.2;
const WHEEL_HEIGHT = 4;

const { abs, cos, floor, hypot, max, min, sin, PI } = Math;

const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const across = (material: Material, [y0, z0, w0]: Edge, [y1, z1, w1]: Edge): Panel => [
  material,
  [-w0, y0, z0],
  [-w1, y1, z1],
  [w1, y1, z1],
  [w0, y0, z0],
];

function wheel(side: number, middleZ: number): Panel[] {
  const outside = 10.6;
  const inside = 7;
  return Array.from({ length: WHEEL_SEGMENTS }, (_, i): Panel[] => {
    const from = (i / WHEEL_SEGMENTS) * 2 * PI;
    const to = ((i + 1) / WHEEL_SEGMENTS) * 2 * PI;
    const rim = (radius: number, angle: number, x: number): Point => [
      x * side,
      WHEEL_HEIGHT + radius * sin(angle),
      middleZ + radius * cos(angle),
    ];
    return [
      [
        'tyre',
        rim(WHEEL_RADIUS, from, outside),
        rim(WHEEL_RADIUS, to, outside),
        rim(HUB_RADIUS, to, outside),
        rim(HUB_RADIUS, from, outside),
      ],
      ['hub', rim(HUB_RADIUS, from, outside), rim(HUB_RADIUS, to, outside), rim(0, to, outside), rim(0, from, outside)],
      [
        'tyre',
        rim(WHEEL_RADIUS, from, inside),
        rim(WHEEL_RADIUS, to, inside),
        rim(WHEEL_RADIUS, to, outside),
        rim(WHEEL_RADIUS, from, outside),
      ],
    ];
  }).flat();
}

function carSide(side: number): Panel[] {
  const outer = 10 * side;
  const roof = 7.5 * side;
  const lightOuter = 9 * side;
  return [
    ['body', [outer, 3, -23], [outer, 9, -23], [outer, 10.5, -13], [outer, 3, -13]],
    ['body', [outer, 3, -13], [outer, 10.5, -13], [outer, 10.5, 11], [outer, 3, 11]],
    ['body', [outer, 3, 11], [outer, 10.5, 11], [outer, 8, 23], [outer, 3, 23]],
    ['glass', [outer, 10.5, -13], [roof, 16.5, -7], [roof, 16.5, 4], [outer, 10.5, 11]],
    ['tailLight', [lightOuter, 6, -23.2], [lightOuter, 8.4, -23.2], [4.5 * side, 8.4, -23.2], [4.5 * side, 6, -23.2]],
    ['headlight', [lightOuter, 5.2, 23.2], [lightOuter, 7.4, 23.2], [5 * side, 7.4, 23.2], [5 * side, 5.2, 23.2]],
    ...wheel(side, -14),
    ...wheel(side, 14),
  ];
}

const wingPost = (x: number): Panel => ['body', [x, 9, -22], [x, 14, -22], [x, 14, -20], [x, 9, -20]];

const CAR: Panel[] = [
  ...carSide(-1),
  ...carSide(1),
  across('body', [3, -23, 10], [9, -23, 10]),
  across('body', [9, -23, 10], [10.5, -13, 10]),
  across('glass', [10.5, -13, 10], [16.5, -7, 7.5]),
  across('body', [16.5, -7, 7.5], [16.5, 4, 7.5]),
  across('glass', [16.5, 4, 7.5], [10.5, 11, 10]),
  across('body', [10.5, 11, 10], [8, 23, 10]),
  across('body', [8, 23, 10], [3, 23, 10]),
  across('body', [14, -23, 10], [14, -18.5, 10]),
  wingPost(-7),
  wingPost(7),
];

function projectionFor(angle: number): (point: Point) => Corner {
  const cosTurn = cos(angle);
  const sinTurn = sin(angle);
  return ([x, y, z]) => {
    const turnedX = x * cosTurn + z * sinTurn;
    const turnedZ = -x * sinTurn + z * cosTurn;
    const tiltedY = (y - CENTRE_HEIGHT) * COS_TILT - turnedZ * SIN_TILT;
    const nearness = (y - CENTRE_HEIGHT) * SIN_TILT + turnedZ * COS_TILT;
    const scale = (ZOOM / (CAMERA_DISTANCE - nearness)) * PIXEL_ASPECT;
    return {
      x: 60 + turnedX * scale,
      y: 35 - tiltedY * scale,
      nearness,
      inSpace: [turnedX, y, turnedZ],
    };
  };
}

function lightOn(a: Corner, b: Corner, c: Corner, d: Corner): number {
  const lastSide = minus(d.inSpace, a.inSpace);
  const isTriangle = !hypot(...lastSide);
  const normal = cross(minus(b.inSpace, a.inSpace), isTriangle ? minus(c.inSpace, a.inSpace) : lastSide);
  const length = hypot(...normal) || 1;
  const [x, y, z] = [normal[0] / length, normal[1] / length, normal[2] / length];
  const towardsViewer = y * SIN_TILT + z * COS_TILT < 0 ? -1 : 1;
  return max(0, towardsViewer * x * TO_LIGHT[0] + towardsViewer * y * TO_LIGHT[1] + towardsViewer * z * TO_LIGHT[2]);
}

function paintMaterial(pen: Pen, x: number, y: number, material: Material, light: number): void {
  switch (material) {
    case 'body':
      pen.paintLight(x, y, 1.3 + light * 2.7);
      break;
    case 'glass':
      pen.paintLight(x, y, 0.3 + light * 1.1);
      break;
    case 'hub':
      pen.paintLight(x, y, 2.6);
      break;
    case 'tyre':
      pen.paint(x, y, TYRE_COLOUR);
      break;
    case 'headlight':
      pen.paint(x, y, BRIGHT);
      break;
    case 'tailLight':
      pen.paint(x, y, RED);
      break;
  }
}

function drawGround(pen: Pen): void {
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLUMNS; x++) {
      const distance = hypot((x - 60) / 56, (y - 45) / 23);
      if (distance < 1) pen.paintGrey(x, y, 1.5 * (1 - distance));
    }
}

function forTriangle(
  a: Corner,
  b: Corner,
  c: Corner,
  onSquare: (x: number, y: number, nearness: number) => void,
): void {
  const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  if (abs(area) < 1.5) return;
  const left = max(0, floor(min(a.x, b.x, c.x)));
  const right = min(COLUMNS - 1, max(a.x, b.x, c.x));
  const top = max(0, floor(min(a.y, b.y, c.y)));
  const bottom = min(ROWS - 1, max(a.y, b.y, c.y));
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++) {
      const towardsB = ((x - a.x) * (c.y - a.y) - (c.x - a.x) * (y - a.y)) / area;
      const towardsC = ((b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)) / area;
      if (towardsB < -0.01 || towardsC < -0.01 || towardsB + towardsC > 1.01) continue;
      onSquare(x, y, a.nearness + towardsB * (b.nearness - a.nearness) + towardsC * (c.nearness - a.nearness));
    }
}

function drawCar(pen: Pen, angle: number): void {
  const nearest = new Float32Array(COLUMNS * ROWS).fill(-1e9);
  const project = projectionFor(angle);
  drawGround(pen);
  for (const [material, ...points] of CAR) {
    const [a, b, c, d] = [project(points[0]), project(points[1]), project(points[2]), project(points[3])];
    const light = lightOn(a, b, c, d);
    const lift = material === 'body' || material === 'glass' ? 0 : DETAIL_LIFT;
    const paintIfNearest = (x: number, y: number, nearness: number) => {
      const at = y * COLUMNS + x;
      if (nearness + lift <= nearest[at]!) return;
      nearest[at] = nearness + lift;
      paintMaterial(pen, x, y, material, light);
    };
    forTriangle(a, b, c, paintIfNearest);
    forTriangle(a, c, d, paintIfNearest);
  }
}

export const turningCar: FeatureDrawing = {
  steps: TURN_STEPS,
  draw(pen, step) {
    const turned = step === AT_REST ? 0 : easeOut(step / TURN_STEPS) * 2 * PI;
    drawCar(pen, ANGLE_AT_REST + turned);
  },
};
