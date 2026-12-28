import type { FlowWorkflow } from '../../api/types';
import kitLoop from './fixtures/workflows/kit-loop-v7.json';
import { buildStrips, labelFor, ringFigures } from './ringModel';
import { parseFilters } from './url';

const thresholds = { inactiveDays: 5, oldDays: 28, finishedDays: 7 };
type State = FlowWorkflow['states'][number];

const workflow = (
  counts: Record<string, Partial<State>> = {},
  more: Partial<FlowWorkflow> = {},
): FlowWorkflow => ({
  name: 'kit-loop',
  version: 7,
  basis: 'declared',
  initial: 'planned',
  oldInitial: 0,
  edges: kitLoop.edges.map((e) => ({ ...e, declared: true })),
  states: kitLoop.states.map((s) => {
    const c = { yours: 0, stuck: 0, onTrack: 0, unassessed: 0, finished: 0, ...counts[s.name] };
    const open = c.yours + c.stuck + c.onTrack + c.unassessed;
    return { ...s, declared: true, ...c, open };
  }),
  ...more,
});

const figures = (w: FlowWorkflow, label: string) =>
  ringFigures(
    w,
    buildStrips([w])[0].rings.find((r) => r.label === label)!,
    thresholds,
  );

it('adds up the segments of a ring across its states', () => {
  const w = workflow(
    { reviewed: { yours: 1, onTrack: 2 }, verified: { stuck: 3, onTrack: 1, unassessed: 1 } },
    { groups: [{ name: 'Checking', states: ['reviewed', 'verified'] }] } as Partial<FlowWorkflow>,
  );
  const ring = figures(w, 'Checking');
  expect(ring.count).toBe(8);
  expect(ring.segments.map((s) => [s.key, s.count])).toEqual([
    ['yours', 1],
    ['stuck', 3],
    ['on_track', 3],
    ['unassessed', 1],
  ]);
});

it('notes the most urgent status: yours, then stuck, then unassessed', () => {
  const note = (c: Partial<State>) => figures(workflow({ reviewed: c }), 'reviewed').note;
  expect(note({ yours: 2, stuck: 3, unassessed: 1 })).toBe('2 yours');
  expect(note({ stuck: 3, unassessed: 1 })).toBe('3 stuck');
  expect(note({ unassessed: 1, onTrack: 4 })).toBe('1 unassessed');
  expect(note({ onTrack: 4 })).toBeNull();
});

it('keeps the initial ring neutral and notes only its old tasks', () => {
  const counts = { planned: { yours: 1, stuck: 4 } };
  const old = figures(workflow(counts, { oldInitial: 3 }), 'planned');
  expect(old.note).toBe('3 older than 4 weeks');
  expect(old.segments.map((s) => [s.key, s.count])).toEqual([['neutral', 5]]);
  expect(figures(workflow(counts), 'planned').note).toBeNull();
});

it('shows the first ring like any other when HQ names no initial state', () => {
  const state = { declared: true, final: false, yours: 0, onTrack: 0, unassessed: 0, finished: 0 };
  const w = workflow(
    {},
    {
      basis: 'observed',
      initial: null,
      oldInitial: 3,
      states: [
        { ...state, name: 'doing', open: 5, stuck: 5 },
        { ...state, name: 'checking', open: 0, stuck: 0 },
      ],
      edges: [{ from: 'doing', to: 'checking', declared: false }],
    },
  );
  const first = ringFigures(w, buildStrips([w])[0].rings[0]!, thresholds);
  expect(first.segments.map((s) => [s.key, s.count])).toEqual([['stuck', 5]]);
  expect(first.note).toBe('5 stuck');
});

it('counts finished tasks in the last ring and splits them by state', () => {
  const w = workflow({ merged: { finished: 22 }, dropped: { finished: 3 } });
  expect(figures(w, 'Finished')).toMatchObject({ count: 25, note: '3 dropped, 22 merged' });
});

it('notes the period when the last ring has one final state', () => {
  const w = workflow({ merged: { finished: 2 } });
  const one = { ...w, states: w.states.filter((s) => !['approved', 'dropped'].includes(s.name)) };
  expect(figures(one, 'merged')).toMatchObject({ count: 2, note: 'last 7 days' });
});

it('orders strips by open work and leaves empty states off the side line', () => {
  const quiet = workflow({ changes: { stuck: 1 } });
  const busy = workflow({ stopped: { stuck: 2 } }, { version: 8 });
  const strips = buildStrips([quiet, busy]);
  expect(strips.map((s) => s.title)).toEqual(['kit-loop v8', 'kit-loop v7']);
  expect(strips[1].offPath).toEqual([{ name: 'changes', open: 1 }]);
});

it('names a destination only when every strip labels it the same', () => {
  const grouped = workflow({}, {
    version: 8,
    groups: [{ name: 'Checking', states: ['reviewed'] }],
  } as Partial<FlowWorkflow>);
  const labelOf = labelFor(buildStrips([workflow(), grouped]));
  expect(labelOf('verified')).toBe('verified');
  expect(labelOf('merged')).toBe('Finished');
  expect(labelOf('reviewed')).toBeNull();
  expect(labelOf('changes')).toBe('changes');
  expect(labelOf('nowhere')).toBeNull();
});

it('keeps a chosen state with no open tasks on the side line of its own strip', () => {
  const filters = { ...parseFilters(''), workflow: 'kit-loop v7', states: ['changes'] };
  const strips = buildStrips([workflow(), workflow({}, { version: 8 })], filters);
  expect(Object.fromEntries(strips.map((s) => [s.key, s.offPath]))).toEqual({
    'kit-loop v7': [{ name: 'changes', open: 0 }],
    'kit-loop v8': [],
  });
});

it('words a period of one in the singular', () => {
  const one = { inactiveDays: 5, oldDays: 7, finishedDays: 1 };
  const note = (w: FlowWorkflow, at: number, of = one) =>
    ringFigures(w, buildStrips([w])[0].rings.at(at)!, of).note;
  const w = workflow({}, { oldInitial: 3 });
  expect(note(w, 0)).toBe('3 older than 1 week');
  expect(note(w, 0, { ...one, oldDays: 1 })).toBe('3 older than 1 day');
  expect(note(w, -1)).toBe('last 1 day');
});

it('reads both periods from the thresholds HQ sends', () => {
  const sent = { inactiveDays: 5, oldDays: 14, finishedDays: 3 };
  const w = workflow({}, { oldInitial: 2 });
  const { rings } = buildStrips([w])[0];
  expect(ringFigures(w, rings[0]!, sent).note).toBe('2 older than 2 weeks');
  expect(ringFigures(w, rings.at(-1)!, sent).note).toBe('last 3 days');
});

it('titles the strip of the unnamed workflow', () => {
  expect(buildStrips([workflow({}, { name: '' })])[0].title).toBe('No workflow');
});
