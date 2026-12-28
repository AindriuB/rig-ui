import { describe, expect, it } from 'vitest';
import type { FeedItem } from '../../api/types';
import { groupMoves, summarise, type Place } from './changes';

const move = (task: string, from: string, to: string) =>
  ({ repo: 'r', task, event: { kind: 'transition', data: { from, to } } }) as FeedItem;
const note = { repo: 'r', task: 'n', event: { kind: 'note', data: {} } } as FeedItem;

const rings: Record<string, string> = { a: 'A', b: 'B', b2: 'B', c: 'C' };
const place: Place = (item) => {
  if (item.event.kind !== 'transition') throw new Error('not a transition');
  const { from, to } = item.event.data;
  const [f, t] = [rings[from], rings[to]];
  return f && t ? { strip: 's', from: f, to: t, forward: f < t, label: `${f}-${t}` } : null;
};

describe('groupMoves', () => {
  it('gives two tasks moving between the same rings one entry with count 2', () => {
    expect(groupMoves([move('1', 'a', 'b'), move('2', 'a', 'b2')], place).moves).toEqual([
      { strip: 's', from: 'A', to: 'B', forward: true, label: 'A-B', count: 2 },
    ]);
  });

  it('keeps a forward and a return move between two rings separate', () => {
    const { moves } = groupMoves([move('1', 'a', 'b'), move('2', 'b', 'a')], place);
    expect(moves.map((m) => [m.from, m.to, m.forward, m.count])).toEqual([
      ['A', 'B', true, 1],
      ['B', 'A', false, 1],
    ]);
  });

  it('keeps the same pair on different strips separate', () => {
    const { moves } = groupMoves([move('1', 'a', 'b'), move('2', 'a', 'b')], (item) => ({
      ...place(item)!,
      strip: item.task!,
    }));
    expect(moves.map((m) => [m.strip, m.count])).toEqual([
      ['1', 1],
      ['2', 1],
    ]);
  });

  it('keeps both moves of one task that goes A to B to C', () => {
    const items = [move('1', 'a', 'b'), move('1', 'b', 'c')];
    expect(groupMoves(items, place).moves.map((m) => m.label)).toEqual(['A-B', 'B-C']);
    expect(summarise(items, (s) => s)).toBe('2 changes: 1 to b, 1 to c');
  });

  it('reports a move inside one ring as a touched ring only', () => {
    const items = [move('1', 'b', 'b2'), move('2', 'b2', 'b')];
    expect(groupMoves(items, place)).toEqual({ moves: [], rings: [{ strip: 's', ring: 'B' }] });
  });

  it('skips other events and moves that cannot be placed', () => {
    expect(groupMoves([note, move('1', 'a', 'x')], place)).toEqual({ moves: [], rings: [] });
  });
});

describe('summarise', () => {
  const labels: Record<string, string> = {
    reviewed: 'Review',
    done: 'Done',
    build: 'Build',
    ready: 'Ready',
    plan: 'Plan',
  };
  const labelOf = (state: string) => labels[state] ?? null;
  const to = (...states: string[]) => states.map((s, i) => move(String(i), 'x', s));

  it('counts changes by destination, largest first', () => {
    const items = [...to('done', 'reviewed', 'reviewed', 'done', 'reviewed'), note];
    expect(summarise(items, labelOf)).toBe('5 changes: 3 to Review, 2 to Done');
  });

  it('breaks ties by name and names at most three destinations', () => {
    const items = to('ready', 'plan', 'done', 'build', 'reviewed', 'reviewed');
    expect(summarise(items, labelOf)).toBe(
      '6 changes: 2 to Review, 1 to Build, 1 to Done, and 2 more',
    );
  });

  it('counts the changes, not the destinations, that it leaves unnamed', () => {
    const split = (state: string, n: number) => to(...Array<string>(n).fill(state));
    const items = [
      ...split('done', 5),
      ...split('reviewed', 4),
      ...split('build', 3),
      ...split('plan', 2),
    ];
    expect(summarise(items, labelOf)).toBe(
      '14 changes: 5 to Done, 4 to Review, 3 to Build, and 2 more',
    );
  });

  it('words one change in the singular', () => {
    expect(summarise(to('reviewed'), labelOf)).toBe('1 change: 1 to Review');
  });

  it('counts a move it cannot label', () => {
    expect(summarise(to('reviewed', 'elsewhere'), labelOf)).toBe('2 changes: 1 to Review');
    expect(summarise(to('elsewhere'), labelOf)).toBe('1 change');
  });

  it('has nothing to say without a transition', () => {
    expect(summarise([note], labelOf)).toBeNull();
  });
});
