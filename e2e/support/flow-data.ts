// One generated HQ world for the Flow and Tasks pages: 600 open tasks, 14 people, two versions of a
// workflow and one without a definition. Every answer is worked out from the same tasks.
import type { Page } from '@playwright/test';
import { tasksFixture } from '../../src/api/fixtures';
import type {
  FeedItem,
  FlowSnapshot,
  FlowWorkflow,
  TaskReason,
  TaskStatus,
  TaskSummary,
} from '../../src/api/types';
import { expect, sampleFeedItem, type RecordedRequest } from './test';

/** The mock issuer's subject, so `waiting_on` this person is "yours". */
export const VIEWER = 'e2e-user';
export const LONG_NAME = 'alexandria.konstantinopoulos@example.com';
export const PEOPLE = [
  'bo',
  'cy',
  VIEWER,
  LONG_NAME,
  'ann',
  'dee',
  'eli',
  'fay',
  'gus',
  'hal',
  'ivy',
  'jon',
  'kim',
  'lee',
];

const FINAL = ['merged', 'dropped', 'done'];
const DAY = 86_400_000;

interface Definition {
  name: string;
  version: number;
  basis: 'declared' | 'observed';
  initial: string;
  states: string[];
  edges: [string, string][];
}

const chain = (...names: string[]) =>
  names.slice(1).map((to, i): [string, string] => [names[i]!, to]);

const DEFINITIONS: Definition[] = [
  {
    name: 'kit-loop',
    version: 7,
    basis: 'declared',
    initial: 'planned',
    states: [
      'planned',
      'implementing',
      'changes',
      'reviewed',
      'verified',
      'pr_open',
      'ci_green',
      'ready',
      'merged',
      'dropped',
    ],
    edges: [
      ...chain(
        'planned',
        'implementing',
        'reviewed',
        'verified',
        'pr_open',
        'ci_green',
        'ready',
        'merged',
      ),
      ['reviewed', 'changes'],
      ['changes', 'implementing'],
      ['*', 'dropped'],
    ],
  },
  {
    name: 'kit-loop',
    version: 6,
    basis: 'declared',
    initial: 'planned',
    states: ['planned', 'implementing', 'changes', 'reviewed', 'verified', 'merged'],
    edges: [
      ...chain('planned', 'implementing', 'reviewed', 'verified', 'merged'),
      ['reviewed', 'changes'],
      ['changes', 'implementing'],
    ],
  },
  {
    name: 'triage',
    version: 1,
    basis: 'observed',
    initial: 'inbox',
    states: ['inbox', 'working', 'waiting', 'done'],
    edges: [...chain('inbox', 'working', 'waiting'), ['working', 'done']],
  },
];

interface WorldTask {
  id: string;
  repo: string;
  title: string;
  flow: Definition;
  state: string;
  developer: string;
  reasons: TaskReason[];
  assessed: boolean;
}

export interface Move {
  id: string;
  from: string;
  to: string;
  reasons: TaskReason[];
}

const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

function reason(key: string, days: number): TaskReason {
  const [kind, subject] = key.split(':') as [string, string | undefined];
  const text = subject ?? (kind === 'limit_reached' ? 'Retry limit reached' : undefined);
  return {
    key,
    kind,
    text:
      text ?? (kind === 'blocking_findings' ? 'Open blocking findings' : 'No activity for 5 days'),
    since: ago(days),
    sinceBasis: kind === 'waiting_on' ? 'requested' : 'state_entered',
  };
}

// Workflow, state, how many, reason key, assessed.
const BLOCKS: [number, string, number, string | null, boolean][] = [
  [0, 'ready', 60, 'human_action:merge', true],
  [0, 'reviewed', 8, `waiting_on:${VIEWER}`, true],
  [0, 'reviewed', 50, 'waiting_on:ann', true],
  [0, 'changes', 40, 'blocking_findings', true],
  [0, 'implementing', 30, 'limit_reached', true],
  [0, 'pr_open', 60, null, true],
  [0, 'implementing', 40, null, true],
  [0, 'verified', 22, null, false],
  [0, 'planned', 50, null, true],
  [1, 'implementing', 60, null, true],
  [1, 'reviewed', 20, 'inactive', true],
  [1, 'planned', 40, null, true],
  [1, 'verified', 30, null, false],
  [2, 'inbox', 30, null, true],
  [2, 'working', 40, null, true],
  [2, 'waiting', 20, 'human_action:reply', true],
];

function generate(): WorldTask[] {
  const rest = PEOPLE.slice(2);
  const open = BLOCKS.flatMap(([flow, state, count, key, assessed]) =>
    Array.from({ length: count }, () => ({ flow, state, key, assessed })),
  ).map(({ flow, state, key, assessed }, i): WorldTask => ({
    id: `W${i}`,
    repo: `org/project-${i % 5}`,
    title: i % 97 === 0 ? `Change ${i} ${'unbroken_identifier_'.repeat(5)}` : `Change ${i}`,
    flow: DEFINITIONS[flow]!,
    state,
    // The first two are close together, so finishing work swaps them.
    developer: i < 80 ? 'bo' : i < 150 ? 'cy' : rest[i % rest.length]!,
    // The later the task, the shorter the wait, so HQ's order is the id order.
    reasons: key ? [reason(key, 20 - i / 100)] : [],
    assessed,
  }));
  const finished = Array.from({ length: 28 }, (_, i): WorldTask => ({
    id: `F${i}`,
    repo: `org/project-${i % 5}`,
    title: `Finished ${i}`,
    flow: DEFINITIONS[0]!,
    state: i < 25 ? 'merged' : 'dropped',
    developer: rest[i % rest.length]!,
    reasons: [],
    assessed: true,
  }));
  return [...open, ...finished];
}

const isOpen = (t: WorldTask) => !FINAL.includes(t.state);
const label = (t: WorldTask) => `${t.flow.name} v${t.flow.version}`;

function statusOf(t: WorldTask): TaskStatus | null {
  if (!isOpen(t)) return null;
  if (t.reasons.some((r) => r.key === `waiting_on:${VIEWER}`)) return 'yours';
  if (t.reasons.length) return 'stuck';
  return t.assessed ? 'on_track' : 'unassessed';
}

const COUNT = {
  yours: 'yours',
  stuck: 'stuck',
  on_track: 'onTrack',
  unassessed: 'unassessed',
} as const;
const counts = (tasks: WorldTask[]) => {
  const out = { open: 0, yours: 0, stuck: 0, onTrack: 0, unassessed: 0 };
  for (const t of tasks) {
    const status = statusOf(t);
    if (!status) continue;
    out.open++;
    out[COUNT[status]]++;
  }
  return out;
};

const earliest = (times: (string | null)[]) => times.filter(Boolean).sort()[0] ?? null;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The repository, developer, state and workflow filters of both reads. */
function scoped(tasks: WorldTask[], q: URLSearchParams) {
  const any = (name: string, value: string) => !q.has(name) || q.getAll(name).includes(value);
  return tasks.filter(
    (t) =>
      any('repo', t.repo) &&
      any('developer', t.developer) &&
      any('state', t.state) &&
      any('workflow', label(t)),
  );
}

function summary(t: WorldTask): TaskSummary {
  return {
    ...tasksFixture[0]!,
    id: t.id,
    repo: t.repo,
    short: t.id.toLowerCase(),
    slug: t.id.toLowerCase(),
    title: t.title,
    state: t.state,
    workflow: { name: t.flow.name, version: t.flow.version },
    developers: [t.developer],
    openBlocking: 0,
    openFindings: 0,
    updated: ago(0),
    status: statusOf(t),
    reasons: t.reasons,
  };
}

export function createWorld() {
  const tasks = generate();
  const byId = new Map(tasks.map((t) => [t.id, t]));

  function flow(q = new URLSearchParams()): FlowSnapshot {
    const scope = scoped(tasks, q);
    const open = scope.filter(isOpen);
    const stuck = open.filter((t) => statusOf(t) === 'stuck');
    const waits = (t: WorldTask, subject: string) =>
      t.reasons.filter((r) => r.key === `waiting_on:${subject}`);

    const workflows = DEFINITIONS.flatMap((d): FlowWorkflow[] => {
      const own = scope.filter((t) => t.flow === d);
      if (!own.length) return [];
      const declared = d.basis === 'declared';
      return [
        {
          name: d.name,
          version: d.version,
          basis: d.basis,
          initial: d.initial,
          oldInitial: 0,
          states: d.states.map((name) => ({
            name,
            declared,
            final: FINAL.includes(name),
            ...counts(own.filter((t) => t.state === name)),
            finished: FINAL.includes(name) ? own.filter((t) => t.state === name).length : 0,
          })),
          edges: d.edges.map(([from, to]) => ({ from, to, declared })),
        },
      ];
    });

    const subjects = new Set(
      open.flatMap((t) => [
        t.developer,
        ...t.reasons.filter((r) => r.kind === 'waiting_on').map((r) => r.text),
      ]),
    );
    const people = [...subjects]
      .map((subject) => {
        const waiting = open.filter((t) => waits(t, subject).length);
        return {
          subject,
          ...counts(open.filter((t) => t.developer === subject)),
          waitingFor: waiting.length,
          waitingSince: earliest(waiting.flatMap((t) => waits(t, subject).map((r) => r.since))),
        };
      })
      .sort((a, b) => b.open - a.open || cmp(a.subject, b.subject));

    const reasons = [...new Set(stuck.flatMap((t) => t.reasons.map((r) => r.key)))]
      .map((key) => {
        const own = stuck.flatMap((t) => t.reasons.filter((r) => r.key === key));
        return { ...own[0]!, since: earliest(own.map((r) => r.since)), count: own.length };
      })
      .sort((a, b) => b.count - a.count || cmp(a.key, b.key));

    const yours = open
      .filter((t) => statusOf(t) === 'yours')
      .sort((a, b) => cmp(a.reasons[0]!.since!, b.reasons[0]!.since!) || cmp(a.id, b.id));

    return {
      asOf: new Date().toISOString(),
      nextExpiry: null,
      thresholds: { inactiveDays: 5, oldDays: 28, finishedDays: 7 },
      totals: {
        ...counts(scope),
        needsSomeone: stuck.filter((t) => t.reasons.some((r) => r.kind === 'human_action')).length,
        finished: scope.length - open.length,
      },
      workflows,
      people,
      reasons,
      yours: yours.slice(0, 200).map(summary),
    };
  }

  /** `GET /v1/tasks`, with offset cursors. */
  function list(q: URLSearchParams) {
    const statuses = q.getAll('status');
    const reasons = q.getAll('reason');
    const waitingOn = q.getAll('waiting_on');
    const openOnly = statuses.length || reasons.length || waitingOn.length;
    const rows = scoped(tasks, q).filter(
      (t) =>
        (!openOnly || isOpen(t)) &&
        (!statuses.length || statuses.includes(statusOf(t)!)) &&
        (!reasons.length ||
          t.reasons.some((r) => reasons.includes(r.key) || reasons.includes(r.kind))) &&
        (!waitingOn.length || t.reasons.some((r) => waitingOn.includes(r.key.split(':')[1] ?? ''))),
    );
    const from = Number(q.get('cursor') ?? 0);
    const to = from + Number(q.get('limit') ?? 50);
    return { items: rows.slice(from, to).map(summary), next: to < rows.length ? String(to) : null };
  }

  /** Changes what the next answers say, and returns the feed item that announces it. */
  function apply(move: Move): FeedItem {
    const task = byId.get(move.id)!;
    expect(task.state, `${move.id} starts where the move says`).toBe(move.from);
    task.state = move.to;
    task.reasons = move.reasons;
    const item = sampleFeedItem({
      repo: task.repo,
      task: task.id,
      developer: task.developer,
      workflow: { name: task.flow.name, version: task.flow.version },
    });
    item.event = {
      ...item.event,
      kind: 'transition',
      data: { from: move.from, to: move.to },
    } as FeedItem['event'];
    return item;
  }

  /**
   * 100 moves that would reorder every list if the page sorted again: the largest reason becomes
   * the smallest, the busiest person drops to second, the three longest waits for the viewer
   * become the shortest, and a new reason appears.
   */
  function script(): Move[] {
    const pick = (flow: number, state: string, key: string | null, count: number) => {
      const found = tasks
        .filter(
          (t) =>
            t.flow === DEFINITIONS[flow] &&
            t.state === state &&
            (t.reasons[0]?.key ?? null) === key,
        )
        .slice(0, count);
      expect(found).toHaveLength(count);
      return found;
    };
    const to = (
      from: WorldTask[],
      state: string,
      reasons: (t: WorldTask) => TaskReason[] = () => [],
    ) => from.map((t): Move => ({ id: t.id, from: t.state, to: state, reasons: reasons(t) }));
    const groups = [
      to(pick(0, 'ready', 'human_action:merge', 45), 'merged'),
      to(pick(0, 'reviewed', `waiting_on:${VIEWER}`, 3), 'changes', () => [
        reason(`waiting_on:${VIEWER}`, 0),
      ]),
      to(pick(0, 'pr_open', null, 20), 'ci_green'),
      to(pick(0, 'implementing', null, 12), 'reviewed', () => [reason('waiting_on:dee', 0)]),
      to(pick(1, 'implementing', null, 10), 'reviewed'),
      to(pick(2, 'working', null, 10), 'done'),
    ];
    // Interleaved, so each batch holds several kinds of move.
    const length = Math.max(...groups.map((g) => g.length));
    return Array.from({ length }, (_, i) => groups.flatMap((g) => g[i] ?? [])).flat();
  }

  return { flow, list, apply, script, task: (id: string) => summary(byId.get(id)!) };
}

export type World = ReturnType<typeof createWorld>;

export interface Read {
  path: 'flow' | 'tasks' | 'task' | 'overview';
  query: URLSearchParams;
  at: number;
}

/** Answers the page's reads from the world. While `down`, every answer is an unreadable 200. */
export async function serve(page: Page, world: World) {
  const hq = { reads: [] as Read[], down: false };
  await page.route(/[/]api[/]v1[/](flow|tasks|overview)([/?]|$)/, (route) => {
    const url = new URL(route.request().url());
    const [, , , what, id, events] = url.pathname.split('/');
    const path = what === 'tasks' && id ? 'task' : (what as 'flow' | 'tasks' | 'overview');
    hq.reads.push({ path, query: url.searchParams, at: Date.now() });
    if (hq.down) return route.fulfill({ contentType: 'application/json', body: 'outage' });
    if (path === 'flow') return route.fulfill({ json: world.flow(url.searchParams) });
    if (path === 'tasks') return route.fulfill({ json: world.list(url.searchParams) });
    if (path === 'overview') {
      const empty = { revision: '1', asOf: new Date().toISOString(), groups: [], items: [] };
      return route.fulfill({ json: { ...empty, next: null } });
    }
    const task = world.task(decodeURIComponent(id!));
    return route.fulfill({
      json: events ? { items: [], next: null } : { ...task, findings: [], notes: [], children: [] },
    });
  });
  return hq;
}

/** Signs in straight to `path`, so the dashboard never loads. */
export const open = (page: Page, path: string) =>
  page.goto(`/auth/login?returnTo=${encodeURIComponent(path)}`);

/** The page follows the stream only once it is open; an earlier move is lost. */
export const streaming = (requests: () => Promise<RecordedRequest[]>) =>
  expect
    .poll(async () => (await requests()).some((r) => r.path === '/v1/events/stream'))
    .toBe(true);

/** Applies and emits each move, one every 100 ms. */
export async function emitMoves(
  world: World,
  emit: (item: FeedItem) => Promise<string>,
  moves: Move[],
) {
  const start = Date.now();
  for (const [i, move] of moves.entries()) {
    await new Promise((r) => setTimeout(r, Math.max(0, start + i * 100 - Date.now())));
    await emit(world.apply(move));
  }
  return { start, end: Date.now() };
}

/** Neither the document nor the page's own scroller is wider than the screen. */
export const fits = (page: Page) =>
  page
    .locator('main')
    .evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth,
    );

/** Links and buttons under 44px high, apart from links inside a sentence. */
export const shortTargets = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('a, button')]
      .filter((el) => el.getClientRects().length)
      .filter(
        (el) =>
          el.tagName !== 'A' ||
          ![...el.parentElement!.childNodes].some(
            (n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim(),
          ),
      )
      .filter((el) => el.getBoundingClientRect().height < 44)
      .map(
        (el) => `${el.tagName} "${el.textContent}" ${el.getBoundingClientRect().height.toFixed(1)}`,
      ),
  );

/**
 * Visible text under 4.5:1 against what is painted behind it, or 3:1 for large text. Colours are
 * painted on a canvas, so any CSS colour syntax is read, and layers and opacity are composited.
 */
export const lowContrast = (page: Page) =>
  page.evaluate(() => {
    type RGBA = [number, number, number, number];
    const context = document
      .createElement('canvas')
      .getContext('2d', { willReadFrequently: true })!;
    const rgba = (colour: string): RGBA => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!, a! / 255];
    };
    const over = ([r, g, b, a]: RGBA, under: RGBA): RGBA => [
      r * a + under[0] * (1 - a),
      g * a + under[1] * (1 - a),
      b * a + under[2] * (1 - a),
      1,
    ];
    const luminance = (c: RGBA) =>
      [c[0], c[1], c[2]]
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);

    const failures: string[] = [];
    let measured = 0;
    for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
      const text = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent!.trim())
        .join('');
      const style = getComputedStyle(el);
      if (!text || !el.getClientRects().length || style.visibility !== 'visible') continue;
      const layers: RGBA[] = [];
      let opacity = 1;
      for (let node: Element | null = el; node; node = node.parentElement) {
        const own = getComputedStyle(node);
        opacity *= Number(own.opacity);
        layers.push(rgba(own.backgroundColor));
      }
      // A ring's number sits on an SVG disc, which is not an ancestor.
      const disc = el.closest('.rs-circle')?.querySelector('.rs-base');
      if (disc) layers.unshift(rgba(getComputedStyle(disc).fill));
      const background = layers.reduceRight((under, layer) => over(layer, under), [
        255, 255, 255, 1,
      ] as RGBA);
      const [r, g, b, a] = rgba(style.color);
      const [light, dark] = [
        luminance(over([r, g, b, a * opacity], background)),
        luminance(background),
      ].sort((x, y) => y - x) as [number, number];
      const ratio = (light + 0.05) / (dark + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      measured++;
      if (ratio < (large ? 3 : 4.5))
        failures.push(`${ratio.toFixed(2)} "${text}" ${el.tagName}.${el.className}`);
    }
    return { measured, failures };
  });
