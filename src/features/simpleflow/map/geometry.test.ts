/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { geometry, type Box, type Geometry } from './geometry';
import { layout, linesFor, type Circle, type Layout, type WorkflowMap } from './layout';

const dir = join(process.cwd(), 'src/features/simpleflow/fixtures/maps');
const fixtures = readdirSync(dir).map((file) => file.replace(/\.json$/, ''));
const load = (name: string): WorkflowMap =>
  JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as WorkflowMap;

// A name of 40 characters wraps to two lines, under it a number and up to three notes.
const tall = (circle: Circle) => 16 * (2 * circle.stages.length + 4);

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const covers = (box: Box, { x, y, r }: Geometry['circles'][number]) => {
  const dx = x - Math.max(box.x, Math.min(x, box.x + box.width));
  const dy = y - Math.max(box.y, Math.min(y, box.y + box.height));
  return dx * dx + dy * dy < r * r;
};

/** Every clash among the count boxes, the circles and the text beside them. */
function clashes({ circles, lines, width, height }: Geometry): string[] {
  const boxes = lines.flatMap((l) => (l.box ? [{ name: `${l.from}>${l.to}`, box: l.box }] : []));
  const found: string[] = [];
  boxes.forEach(({ name, box }, i) => {
    for (const other of boxes.slice(i + 1)) {
      if (overlap(box, other.box)) found.push(`${name} on ${other.name}`);
    }
    for (const circle of circles) {
      if (covers(box, circle)) found.push(`${name} covers ${circle.key}`);
    }
    if (box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > height) {
      found.push(`${name} outside`);
    }
  });
  circles.forEach(({ key, text }, i) => {
    for (const other of circles.slice(i + 1)) {
      if (overlap(text, other.text)) found.push(`text ${key} on text ${other.key}`);
    }
  });
  return found;
}

const keys = (of: Layout) =>
  [...of.main, ...of.side, ...(of.last ? [of.last] : [])].map((c) => c.key);

describe.each(fixtures)('%s', (name) => {
  const of = layout(load(name));
  const chosen = [null, ...keys(of)];

  it('draws every circle and line, with no clash, whatever is chosen', () => {
    for (const key of chosen) {
      const lines = linesFor(of, key);
      const drawn = geometry(of, lines, tall);
      expect(drawn.circles.map((c) => c.key).sort()).toEqual(keys(of).sort());
      expect(drawn.lines.map((l) => [l.from, l.to, l.box !== null])).toEqual(
        lines.map((l) => [l.from, l.to, l.count !== null]),
      );
      expect(clashes(drawn)).toEqual([]);
    }
  });
});

describe('places on the page', () => {
  const of = layout(load('kit-loop-v7'));
  const at = (stage: string) =>
    geometry(of, linesFor(of, null), tall).circles.find((c) => c.key === `s:${stage}`)!;

  it('puts the main path down the left, side circles level with it and stacked', () => {
    expect(at('implementing').y).toBeGreaterThan(at('planned').y);
    expect(at('implementing').x).toBe(at('planned').x);
    expect(at('design').x).toBeGreaterThan(at('planned').x);
    expect(at('design').y).toBe(at('planned').y);
    expect(at('intake').y).toBeGreaterThan(at('design').y);
    // The row grows to hold the stack.
    expect(at('implementing').y).toBeGreaterThan(at('intake').y);
    expect(at('changes').y).toBe(at('implementing').y);
  });
});

/** `size` stages with every route declared and travelled equally. */
function dense(size: number): WorkflowMap {
  const names = Array.from({ length: size }, (_, i) => `n${String(i).padStart(2, '0')}`);
  const routes = names.flatMap((from) =>
    names.filter((to) => to !== from).map((to) => ({ from, to })),
  );
  return {
    name: 'sample',
    versions: [
      {
        version: 1,
        basis: 'declared',
        initial: names[0],
        states: names.map((name, i) => ({ name, final: i === size - 1, open: 1, finished: 0 })),
        edges: routes,
        moves: routes.map((r) => ({ ...r, count: 1000 })),
      },
    ],
  };
}

describe('crowded maps', () => {
  it('moves the rows apart until every count has a place', () => {
    const of = layout(dense(12));
    const lines = linesFor(of, null);
    const counted = geometry(of, lines, tall);
    const bare = geometry(
      of,
      lines.map((l) => ({ ...l, count: null })),
      tall,
    );
    expect(counted.height).toBeGreaterThan(bare.height);
    expect(clashes(counted)).toEqual([]);
  });

  it('lays out 64 densely joined stages in under 1 second', () => {
    const map = dense(64);
    const started = performance.now();
    const of = layout(map);
    const drawn = geometry(of, linesFor(of, null), tall);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(drawn.lines).toHaveLength(64 * 63);
    expect(clashes(drawn)).toEqual([]);
  });
});
