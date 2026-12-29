import type { Circle, Layout, Line } from './layout';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Geometry {
  width: number;
  height: number;
  circles: { key: string; x: number; y: number; r: number; text: Box }[];
  lines: (Line & { path: string; box: Box | null })[];
}

type Point = readonly [number, number];
type Curve = readonly [Point, Point, Point, Point];
type Placed = Geometry['circles'][number];

const RADIUS = 18;
const TEXT_WIDTH = 180;
const TEXT_GAP = 8;
/** The clear space between the two columns, where the lines and their counts go. */
const CORRIDOR = 240;
const MAIN_X = TEXT_WIDTH + TEXT_GAP + RADIUS;
const SIDE_X = MAIN_X + 2 * RADIUS + CORRIDOR;
const WIDTH = SIDE_X + RADIUS + TEXT_GAP + TEXT_WIDTH;
const GAP = 32;
const BOX_HEIGHT = 16;
/** How far along a line one candidate place for a count is from the next. */
const STEP = 12;

/** Main circles and the last one down the left, side circles level with them on the right. */
function arrange(of: Layout, textHeight: (circle: Circle) => number, gap: number) {
  const circles: Placed[] = [];
  const left = [...of.main, ...(of.last ? [of.last] : [])];
  const size = (circle: Circle) => Math.max(2 * RADIUS, textHeight(circle));
  const put = (circle: Circle, x: number, y: number) => {
    const height = textHeight(circle);
    const textX = x === MAIN_X ? 0 : x + RADIUS + TEXT_GAP;
    const text = { x: textX, y: y - height / 2, width: TEXT_WIDTH, height };
    circles.push({ key: circle.key, x, y, r: RADIUS, text });
  };

  let top = gap / 2;
  for (const level of [...left.map((_, i) => i), 'bottom' as const]) {
    const main = level === 'bottom' ? undefined : left[level];
    // The last circle's level is its index in `left`.
    const stack = of.side.filter((c) => c.level === level);
    if (!main && stack.length === 0) continue;
    const first = Math.max(main ? size(main) : 0, stack[0] ? size(stack[0]) : 0);
    let bottom = top;
    if (main) {
      put(main, MAIN_X, top + first / 2);
      bottom = top + first / 2 + size(main) / 2;
    }
    let y = top + first / 2;
    stack.forEach((circle, i) => {
      if (i > 0) y += size(stack[i - 1]) / 2 + gap + size(circle) / 2;
      put(circle, SIDE_X, y);
      bottom = Math.max(bottom, y + size(circle) / 2);
    });
    top = bottom + gap;
  }
  return { circles, height: top - gap / 2 };
}

/** The curve of one line. Opposite lines between two circles never share a path. */
function curve(a: Placed, b: Placed, back: boolean, rows: number): Curve {
  if (a.x === b.x) {
    const side = a.x === SIDE_X;
    // Next one down the main path: straight.
    if (!side && !back && rows === 1) {
      const [from, to] = [a.y + RADIUS, b.y - RADIUS];
      const third = (to - from) / 3;
      return [
        [a.x, from],
        [a.x, from + third],
        [a.x, to - third],
        [a.x, to],
      ];
    }
    const out = side ? -1 : 1;
    const up = b.y < a.y;
    const [near, far] = up ? [80, CORRIDOR - 20] : [44, CORRIDOR - 50];
    const reach = Math.min(far, near + 14 * Math.max(0, rows - 1));
    const x = a.x + out * RADIUS;
    return [
      [x, a.y],
      [x + out * reach, a.y],
      [x + out * reach, b.y],
      [x, b.y],
    ];
  }
  const out = a.x < b.x ? 1 : -1;
  const offset = out * -6;
  const edge = out * Math.sqrt(RADIUS * RADIUS - offset * offset);
  const [start, end] = [a.x + edge, b.x - edge];
  return [
    [start, a.y + offset],
    [start + (out * CORRIDOR) / 2, a.y + offset],
    [end - (out * CORRIDOR) / 2, b.y + offset],
    [end, b.y + offset],
  ];
}

function along([p0, p1, p2, p3]: Curve, t: number): Point {
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [
    a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
    a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
  ];
}

const touches = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** What is already taken, in cells, so that a box is only compared with its neighbours. */
function occupied() {
  const CELL = 32;
  // A flat array, one row of cells after another: far quicker to read than a Map.
  const across = Math.floor(WIDTH / CELL) + 1;
  const cells: (Box[] | undefined)[] = [];
  const first = (at: number) => Math.floor(at / CELL);
  return {
    add(box: Box) {
      for (let x = first(box.x); x <= first(box.x + box.width); x++) {
        for (let y = first(box.y); y <= first(box.y + box.height); y++) {
          (cells[y * across + x] ??= []).push(box);
        }
      }
    },
    // Plain loops: a crowded map asks this hundreds of thousands of times.
    free(box: Box) {
      for (let x = first(box.x); x <= first(box.x + box.width); x++) {
        for (let y = first(box.y); y <= first(box.y + box.height); y++) {
          const cell = cells[y * across + x];
          if (!cell) continue;
          for (const other of cell) {
            if (touches(box, other)) return false;
          }
        }
      }
      return true;
    },
  };
}

/** The place for a count nearest the middle of its line that nothing else has taken. */
function spot(line: Curve, count: number, taken: ReturnType<typeof occupied>): Box | null {
  const width = Math.max(2, String(count).length) * 7 + 10;
  const [p0, p1, p2, p3] = line;
  // The control polygon is never shorter than the curve.
  const length =
    Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) +
    Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) +
    Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
  const steps = Math.ceil(length / STEP);
  for (let i = 0; i <= steps; i++) {
    const t = 0.5 + ((i % 2 ? 1 : -1) * Math.ceil(i / 2)) / steps;
    if (t < 0 || t > 1) continue;
    const [x, y] = along(line, t);
    const box = { x: x - width / 2, y: y - BOX_HEIGHT / 2, width, height: BOX_HEIGHT };
    if (taken.free(box)) return box;
  }
  return null;
}

/** Places every count, or returns null when one has no free place on its line. */
function counts(circles: Placed[], lines: Line[], curves: Curve[]): (Box | null)[] | null {
  const taken = occupied();
  for (const { x, y, r } of circles) {
    taken.add({ x: x - r, y: y - r, width: 2 * r, height: 2 * r });
  }
  const boxes: (Box | null)[] = lines.map(() => null);
  // Level lines have the fewest places, so they choose first.
  const rise = (i: number) => Math.abs(curves[i][3][1] - curves[i][0][1]);
  for (const i of lines.map((_, i) => i).sort((a, b) => rise(a) - rise(b) || a - b)) {
    const { count } = lines[i];
    if (count === null) continue;
    const box = spot(curves[i], count, taken);
    if (!box) return null;
    taken.add(box);
    boxes[i] = box;
  }
  return boxes;
}

const path = ([p0, p1, p2, p3]: Curve) => {
  const at = ([x, y]: Point) => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
  return `M ${at(p0)} C ${at(p1)}, ${at(p2)}, ${at(p3)}`;
};

/**
 * Circle centres, line paths and count boxes, given the height of each circle's text. The rows
 * move apart until every count has a place.
 */
export function geometry(
  of: Layout,
  lines: Line[],
  textHeight: (circle: Circle) => number,
): Geometry {
  // A crowded map starts further apart, about two counts abreast, to save it retries.
  const rows = Math.max(1, of.main.length + of.side.length);
  const counted = lines.filter((l) => l.count !== null).length;
  let gap = Math.max(GAP, Math.round((counted * BOX_HEIGHT) / (2 * rows)));
  for (;;) {
    const { circles, height } = arrange(of, textHeight, gap);
    const at = new Map(circles.map((c) => [c.key, c]));
    // Each circle's place in its own column, counted from the top.
    const row = new Map<string, number>();
    for (const x of [MAIN_X, SIDE_X]) {
      circles.filter((c) => c.x === x).forEach((c, i) => row.set(c.key, i));
    }
    const curves = lines.map((l) =>
      curve(at.get(l.from)!, at.get(l.to)!, l.back, Math.abs(row.get(l.to)! - row.get(l.from)!)),
    );
    const boxes = counts(circles, lines, curves);
    if (boxes) {
      return {
        width: WIDTH,
        height,
        circles,
        lines: lines.map((line, i) => ({ ...line, path: path(curves[i]), box: boxes[i] })),
      };
    }
    gap = Math.ceil(gap * 1.5);
  }
}
