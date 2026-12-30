// Mock rig-hq: GET-only, answers from task 04's fixtures, with a test-only control API.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  costMetricsFixture,
  developersFixture,
  feedFixture,
  fixLoopHistoryFixture,
  flowFixture,
  flowMetricsFixture,
  flowStatesFixture,
  flowTaskStatusFixture,
  reposFixture,
  summaryFixture,
  taskCostFixture,
  tasksFixture,
  teamsFixture,
  workflowsFixture,
} from '../../src/api/fixtures';
import type { FeedItem, TaskSummary } from '../../src/api/types';

export interface RecordedRequest {
  method: string;
  path: string;
  query: Record<string, string | string[]>;
  bearer: boolean;
}

interface LogEntry {
  cursor: number;
  item: FeedItem;
}

interface State {
  /** Oldest first; cursor is the 1-based position. */
  log: LogEntry[];
  taskEvents: Map<string, FeedItem[]>;
  requests: RecordedRequest[];
  tokens: string[];
}

const clone = <T>(v: T): T => structuredClone(v);

/** The task list parameters added with /v1/flow. */
const STATUS_PARAMS = ['status', 'reason', 'waiting_on', 'workflow', 'with_status'];
const STATUSES = ['yours', 'stuck', 'unassessed', 'on_track'];
const KINDS = ['waiting_on', 'human_action', 'limit_reached', 'blocking_findings', 'inactive'];

function statusOf(t: TaskSummary) {
  if (t.state === 'merged') return { status: null, reasons: [] };
  return flowTaskStatusFixture[t.id] ?? { status: 'on_track' as const, reasons: [] };
}

/** HQ adds the task's workflow to each item it serves. */
function withWorkflow(item: FeedItem): FeedItem {
  if ('workflow' in item) return item;
  const task = tasksFixture.find((t) => t.id === item.task && t.repo === item.repo);
  return { ...item, workflow: task?.workflow ?? null };
}

function initialState(): State {
  // The feed fixture is newest first; the log is oldest first.
  const log = [...clone(feedFixture)].reverse().map((item, i) => ({ cursor: i + 1, item }));
  const taskEvents = new Map<string, FeedItem[]>();
  for (const item of [...clone(feedFixture)].reverse()) {
    if (!item.task) continue;
    taskEvents.set(item.task, [...(taskEvents.get(item.task) ?? []), item]);
  }
  // The fix-loop history is the authoritative feed for its task.
  const fl = fixLoopHistoryFixture[0]?.task;
  if (fl) taskEvents.set(fl, clone(fixLoopHistoryFixture));
  return { log, taskEvents, requests: [], tokens: [] };
}

export interface MockRigHq {
  url: string;
  close(): Promise<void>;
}

export async function startMockRigHq(): Promise<MockRigHq> {
  let state = initialState();
  const streams = new Set<ServerResponse>();
  const head = () => state.log[state.log.length - 1]?.cursor ?? 0;

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const problem = (res: ServerResponse, status: number, code: string, detail: string) => {
    res.writeHead(status, { 'content-type': 'application/problem+json' });
    res.end(JSON.stringify({ type: 'about:blank', title: detail, status, code, detail }));
  };
  const frame = (e: LogEntry) =>
    `id: ${e.cursor}\ndata: ${JSON.stringify(withWorkflow(e.item))}\n\n`;

  const cursorError = (res: ServerResponse, what: string) =>
    problem(res, 400, 'INVALID_CURSOR', `${what} is not a valid cursor`);

  const emptyParam = (res: ServerResponse, name: string) =>
    problem(res, 400, 'INVALID_PARAMETER', `${name} must not be empty`);

  /** limit in 1..max (decimal integer), else undefined after answering 400. */
  function parseLimit(
    res: ServerResponse,
    q: URLSearchParams,
    dflt: number,
    max: number,
  ): number | undefined {
    const raw = q.get('limit');
    if (raw === null) return dflt;
    const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!(n >= 1 && n <= max)) {
      problem(res, 400, 'INVALID_PARAMETER', `limit must be between 1 and ${max}`);
      return undefined;
    }
    return n;
  }

  /** Offset-cursor paging; answers the error itself and returns undefined on a bad input. */
  function page<T>(
    res: ServerResponse,
    all: T[],
    q: URLSearchParams,
    dflt: number,
    max: number,
  ): { items: T[]; next: string | null } | undefined {
    const limit = parseLimit(res, q, dflt, max);
    if (limit === undefined) return undefined;
    const raw = q.get('cursor');
    if (raw === '') {
      emptyParam(res, 'cursor');
      return undefined;
    }
    if (raw !== null && !/^\d+$/.test(raw)) {
      cursorError(res, 'cursor');
      return undefined;
    }
    const offset = raw === null ? 0 : Number(raw);
    return {
      items: all.slice(offset, offset + limit),
      next: offset + limit < all.length ? String(offset + limit) : null,
    };
  }

  /** Unpaged lists reject every query parameter. Returns true when it answered. */
  function rejectParams(res: ServerResponse, q: URLSearchParams): boolean {
    const [first] = [...q.keys()];
    if (first === undefined) return false;
    problem(res, 400, 'UNKNOWN_PARAMETER', `unknown query parameter ${first}`);
    return true;
  }

  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

  function tasks(q: URLSearchParams): TaskSummary[] {
    const states = q.getAll('state').flatMap((s) => s.split(','));
    // With any new parameter, repo and developer are any-of; without, only the first counts.
    const extended = STATUS_PARAMS.some((k) => q.has(k));
    const anyOf = (k: string) => (extended ? q.getAll(k) : q.getAll(k).slice(0, 1)).filter(Boolean);
    const repos = anyOf('repo');
    const devs = anyOf('developer');
    const statuses = q.getAll('status');
    const reasons = q.getAll('reason');
    const waitingOn = q.getAll('waiting_on');
    const workflow = q.get('workflow');
    const open = statuses.length || reasons.length || waitingOn.length;
    const team = q.get('team');
    const external = q.get('external');
    const teamRepos = team ? new Set(teamsFixture.find((t) => t.name === team)?.repos ?? []) : null;
    return [...tasksFixture]
      .sort((a, b) => cmp(b.updated, a.updated) || cmp(a.repo, b.repo) || cmp(a.id, b.id))
      .filter(
        (t) =>
          (!repos.length || repos.includes(t.repo)) &&
          (!states.length || states.includes(t.state)) &&
          (!teamRepos || teamRepos.has(t.repo)) &&
          (!devs.length || devs.some((d) => t.developers.includes(d))) &&
          (!external || t.external === external),
      )
      .filter((t) => {
        const { status, reasons: own } = statusOf(t);
        return (
          (!workflow || workflow === `${t.workflow.name} v${t.workflow.version}`) &&
          (!open || status !== null) &&
          (!statuses.length || statuses.includes(status!)) &&
          (!reasons.length ||
            own.some((r) => reasons.includes(r.key) || reasons.includes(r.kind))) &&
          (!waitingOn.length || own.some((r) => waitingOn.some((s) => r.key === `waiting_on:${s}`)))
        );
      })
      .map((t) => (q.get('with_status') === 'true' ? { ...t, ...statusOf(t) } : t));
  }

  /** Answers 400 and returns true for a status, reason kind or flag HQ does not know. */
  function badStatusParam(res: ServerResponse, q: URLSearchParams): boolean {
    const bad =
      q.getAll('status').some((s) => !STATUSES.includes(s)) ||
      q.getAll('reason').some((r) => !KINDS.includes(r.split(':')[0]!)) ||
      !['true', 'false', null].includes(q.get('with_status'));
    if (bad) problem(res, 400, 'INVALID_PARAMETER', 'invalid status, reason or with_status');
    return bad;
  }

  function openStream(req: IncomingMessage, res: ServerResponse, q: URLSearchParams) {
    // Last-Event-ID wins over since; neither starts at the head and replays nothing.
    if (q.get('since') === '') return emptyParam(res, 'since');
    const header = req.headers['last-event-id'];
    const raw = typeof header === 'string' && header !== '' ? header : q.get('since');
    if (raw !== null && !/^\d+$/.test(raw)) return cursorError(res, 'resume cursor');
    const from = raw === null ? head() : Number(raw);
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    res.write(': open\n\n');
    for (const e of state.log) if (e.cursor > from) res.write(frame(e));
    streams.add(res);
    const keepalive = setInterval(() => res.write(': keepalive\n\n'), 10_000);
    keepalive.unref();
    res.on('close', () => {
      clearInterval(keepalive);
      streams.delete(res);
    });
  }

  function readBody(req: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (c: Buffer) => (data += c.toString('utf8')));
      req.on('end', () => resolve(data));
      req.on('error', reject);
    });
  }

  async function control(req: IncomingMessage, res: ServerResponse, path: string) {
    if (path === '/__control/emit' && req.method === 'POST') {
      let item: FeedItem;
      try {
        item = JSON.parse(await readBody(req)) as FeedItem;
      } catch {
        return problem(res, 400, 'BAD_REQUEST', 'body must be one feed item as JSON');
      }
      const entry: LogEntry = { cursor: head() + 1, item };
      state.log.push(entry);
      if (item.task)
        state.taskEvents.set(item.task, [...(state.taskEvents.get(item.task) ?? []), item]);
      for (const s of streams) s.write(frame(entry));
      return json(res, 200, { cursor: String(entry.cursor) });
    }
    if (path === '/__control/reset' && req.method === 'POST') {
      state = initialState();
      for (const s of streams) s.end();
      streams.clear();
      return json(res, 200, { ok: true });
    }
    if (path === '/__control/requests' && req.method === 'GET') {
      return json(res, 200, state.requests);
    }
    // Bearer values seen by the mock, so a test can prove none reaches the browser.
    if (path === '/__control/tokens' && req.method === 'GET') {
      return json(res, 200, [...new Set(state.tokens)]);
    }
    return problem(res, 404, 'NOT_FOUND', 'unknown control path');
  }

  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://mock');
      const path = url.pathname;
      if (path.startsWith('/__control/')) return control(req, res, path);

      const query: Record<string, string | string[]> = {};
      for (const k of new Set(url.searchParams.keys())) {
        const all = url.searchParams.getAll(k);
        query[k] = all.length === 1 ? all[0]! : all;
      }
      const auth = req.headers.authorization;
      state.requests.push({
        method: req.method ?? 'GET',
        path,
        query,
        bearer: typeof auth === 'string' && /^Bearer\s+\S/.test(auth),
      });
      if (typeof auth === 'string') state.tokens.push(auth.replace(/^Bearer\s+/, ''));

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return problem(res, 405, 'METHOD_NOT_ALLOWED', 'GET only');
      }
      const q = url.searchParams;
      if (path === '/healthz') return json(res, 200, { status: 'ok', version: '0.0.0-e2e' });
      const unpaged: Record<string, unknown[]> = {
        '/v1/developers': developersFixture,
        '/v1/repos': reposFixture,
        '/v1/teams': teamsFixture,
      };
      if (unpaged[path]) {
        if (rejectParams(res, q)) return;
        return json(res, 200, { items: unpaged[path] });
      }
      if (path === '/v1/workflows') {
        const sorted = [...workflowsFixture]
          .sort((a, b) => cmp(a.name, b.name))
          .map((w) => ({
            ...w,
            states: [...w.states].sort((a, b) => cmp(a.name, b.name)),
            edges: [...w.edges].sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to)),
          }));
        return json(res, 200, { items: sorted });
      }
      if (path === '/v1/flow') return json(res, 200, flowFixture);
      if (path === '/v1/summary') return json(res, 200, summaryFixture);
      if (path === '/v1/metrics/flow') return json(res, 200, flowMetricsFixture);
      if (path === '/v1/metrics/flow/states') return json(res, 200, flowStatesFixture);
      if (path === '/v1/metrics/cost') return json(res, 200, costMetricsFixture);
      if (path === '/v1/tasks') {
        if (badStatusParam(res, q)) return;
        const p = page(res, tasks(q), q, 50, 200);
        return p && json(res, 200, p);
      }
      if (path === '/v1/events/stream') return openStream(req, res, q);
      if (path === '/v1/events') {
        const limit = parseLimit(res, q, 100, 1000);
        if (limit === undefined) return;
        const raw = q.get('since');
        if (raw === '') return emptyParam(res, 'since');
        if (raw !== null && !/^\d+$/.test(raw)) return cursorError(res, 'since');
        const since = raw === null ? 0 : Number(raw);
        const kinds = q.getAll('kind').flatMap((k) => k.split(','));
        const shown = state.log
          .filter((e) => e.cursor > since)
          .filter((e) => !kinds.length || kinds.includes(e.item.event.kind))
          .slice(0, limit);
        return json(res, 200, {
          items: shown.map((e) => withWorkflow(e.item)),
          next: String(shown.length ? shown[shown.length - 1]!.cursor : since),
        });
      }
      const m = /^\/v1\/tasks\/([^/]+)(\/events|\/cost)?$/.exec(path);
      if (m) {
        // Any id: specs invent tasks with page.route, and a 404 here would log a console error.
        if (m[2] === '/cost') return json(res, 200, taskCostFixture);
        const id = decodeURIComponent(m[1]!);
        const task = tasksFixture.find(
          (t) => t.id === id && (!q.get('repo') || t.repo === q.get('repo')),
        );
        if (!task) return problem(res, 404, 'NOT_FOUND', `no task ${id}`);
        if (m[2]) {
          const events = (state.taskEvents.get(id) ?? [])
            .map((i) => i.event)
            .sort((a, b) => a.seq - b.seq || cmp(a.id, b.id));
          const p = page(res, events, q, 500, 1000);
          return p && json(res, 200, p);
        }
        return json(res, 200, { ...task, findings: [], notes: [], children: [] });
      }
      return problem(res, 404, 'NOT_FOUND', `no route ${path}`);
    })().catch((err: unknown) => {
      if (!res.headersSent) problem(res, 500, 'INTERNAL', String(err));
      else res.destroy();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of streams) s.destroy();
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
