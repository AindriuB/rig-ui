import { test, expect, taskDetailFixture } from './support/test';

const base = {
  ...taskDetailFixture,
  state: 'reviewed',
  previous: 'implementing',
  developers: ['Sam'],
};
const entered = new Date(Date.now() - 2 * 86400000).toISOString();
const updated = new Date(Date.now() - 60000).toISOString();
const transition = {
  v: 1,
  seq: 2,
  id: 'transition',
  actor: 'Ada',
  time: entered,
  kind: 'transition',
  data: { from: 'implementing', to: 'reviewed', sha: 'abc123' },
};
const check = {
  v: 1,
  seq: 3,
  id: 'event-test',
  actor: 'tester',
  kind: 'eval',
  time: updated,
  data: {
    id: 'result1',
    stage: 'Tests',
    verdict: 'pass',
    sha: 'abc123',
    evidence: ['reports/test-summary.json'],
  },
};
const note = {
  v: 1,
  seq: 4,
  id: 'note',
  actor: 'Sam',
  kind: 'note',
  time: updated,
  data: { text: 'Any news?' },
};

test('current HQ shows recorded facts and prioritises open findings without inferring eligibility', async ({
  signedIn: page,
}) => {
  const t = {
    ...base,
    updated,
    openBlocking: 1,
    openFindings: 2,
    task: { state: 'reviewed', reason: 'Review requested', stateSha: 'abc123' },
    findings: [
      { summary: 'Resolved item', severity: 'P1', status: 'fixed' },
      { summary: 'Spelling', severity: 'P3', status: 'open' },
      { summary: 'Missing regression test', severity: 'P2', status: 'open', sha: 'abc123' },
    ],
  };
  await page.route('**/api/v1/tasks?*', (r) => r.fulfill({ json: { items: [t], next: null } }));
  await page.route('**/api/v1/tasks/' + t.id + '?*', (r) => r.fulfill({ json: t }));
  await page.route('**/api/v1/tasks/' + t.id + '/events?*', (r) =>
    r.fulfill({ json: { items: [transition, note], next: null } }),
  );
  await page.goto('/queue');
  await expect(page.getByRole('button', { name: /Waiting on me/ })).toHaveCount(0);
  await page.locator('a[data-task]').click();
  await expect(page.getByText(/Entered 2d/)).toBeVisible();
  await expect(page.getByText('Recorded reason · Review requested')).toBeVisible();
  await expect(page.getByText('Revision at entry · abc123')).toBeVisible();
  await expect(page.getByText('Next responsible person unknown.')).toBeVisible();
  await page.getByRole('button', { name: 'Review findings' }).click();
  await expect(page.getByRole('heading', { name: 'Findings' })).toBeFocused();
  await expect(page.locator('.queue-findings li').first()).toContainText('Missing regression test');
  await expect(page.getByText(/Waiting on Sam/)).toHaveCount(0);
});

test('raw evaluations are historical even when HQ skipped events', async ({ signedIn: page }) => {
  const t = { ...base, task: { state: 'reviewed', skipped: 1, stateSha: 'def456' } };
  await page.route('**/api/v1/tasks/' + t.id + '?*', (r) => r.fulfill({ json: t }));
  await page.route('**/api/v1/tasks/' + t.id + '/events?*', (r) =>
    r.fulfill({ json: { items: [transition, check], next: null } }),
  );
  await page.goto('/run/' + t.repo + '/' + t.id + '?queue=all');
  await expect(page.getByText(/HQ skipped some events/)).toBeVisible();
  await expect(page.getByText('Tests · pass')).toBeVisible();
  await expect(page.getByText('reports/test-summary.json')).toBeVisible();
  await expect(page.getByText(/Entered |Evidence outdated|Waiting on Sam/)).toHaveCount(0);
});

// Proposed HQ response only. No demo records are injected into the live app.
test('viewer-specific waiting, superseded evidence, healthy work and incomplete coverage', async ({
  signedIn: page,
}) => {
  const a = { v: 1, state: 'reviewed', waitingOnViewer: false };
  const tasks = [
    {
      ...base,
      id: 'a',
      title: 'Review SDK upgrade',
      updated,
      attention: {
        ...a,
        status: 'waiting',
        waitingOnViewer: true,
        waitingOn: 'Sam',
        waitingSince: new Date(Date.now() - 21600000).toISOString(),
        reason: 'Acceptance requested',
        next: 'Record acceptance for abc123',
      },
    },
    {
      ...base,
      id: 'b',
      title: 'Export retry',
      attention: {
        ...a,
        status: 'blocked',
        reason: 'Evidence outdated',
        next: 'Rerun verification for def456',
        head: 'def456',
        evidenceEventId: check.id,
      },
    },
    {
      ...base,
      id: 'c',
      title: 'Healthy progress',
      attention: { ...a, status: 'progress', reason: 'Automated checks running' },
    },
    { ...base, id: 'd', title: 'Missing assessment', attention: null },
  ];
  await page.route('**/api/v1/tasks?*', (r) => r.fulfill({ json: { items: tasks, next: null } }));
  for (const t of tasks) {
    await page.route('**/api/v1/tasks/' + t.id + '?*', (r) => r.fulfill({ json: t }));
    await page.route('**/api/v1/tasks/' + t.id + '/events?*', (r) =>
      r.fulfill({ json: { items: [transition, check, note], next: null } }),
    );
  }
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/queue?queue=attention');
  await expect(page.getByRole('button', { name: 'Needs attention (2)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByText(/Assessment unavailable for 1 of 4/)).toBeVisible();
  await page.getByRole('button', { name: 'Waiting on me (1)' }).click();
  await expect(page.locator('a[data-task]')).toHaveCount(1);
  await page.getByRole('link', { name: /Review SDK upgrade/ }).click();
  await expect(page.getByText('Waiting on Sam')).toBeVisible();
  await expect(page.getByText(/Waiting for 6h/)).toBeVisible();
  await expect(page.getByText(/Record acceptance for abc123/)).toBeVisible();
  await page.goBack();
  await page.getByRole('button', { name: 'Blocked (1)' }).click();
  await page.getByRole('link', { name: /Export retry/ }).click();
  await expect(page.getByText('Evidence outdated')).toBeVisible();
  await expect(page.getByText('Branch head · def456')).toBeVisible();
  await page.getByRole('button', { name: 'View Tests evidence' }).click();
  await expect(page.locator('.queue-findings li').first()).toBeFocused();
  await expect(page.locator('.queue-findings li').first()).toContainText('abc123');
  expect(await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.goBack();
  await page.getByRole('button', { name: 'All tasks (4)' }).click();
  await expect(page.getByText('Automated checks running')).toBeVisible();
});

test('open task receives a new evaluation once without assigning the actor', async ({
  signedIn: page,
  emit,
}) => {
  const t = taskDetailFixture;
  await page.goto('/run/' + t.repo + '/' + t.id + '?queue=all');
  await expect(page.locator('.queue-history li')).toHaveCount(6);
  const event = { ...check, kind: 'eval' as const, id: 'live-eval', seq: 1000 };
  await emit({
    repo: t.repo,
    task: t.id,
    event,
    developer: 'Sam',
    clone: 'dev',
    receivedAt: updated,
  });
  await expect(page.getByText('Tests · pass')).toBeVisible();
  await expect(page.getByText(/Waiting on Sam/)).toHaveCount(0);
});

test('HQ entry time and recorded checks survive missing history and a live claim release', async ({
  signedIn: page,
  emit,
}) => {
  const t = { ...base, updated, stateEnteredAt: entered };
  let released = false;
  await page.route('**/api/v1/tasks?*', (r) => r.fulfill({ json: { items: [t], next: null } }));
  await page.route('**/api/v1/tasks/' + t.id + '?*', (r) =>
    r.fulfill({
      json: {
        ...t,
        task: {
          state: t.state,
          evals: [{ ...check.data, actor: check.actor, created: updated }],
          claim: released
            ? undefined
            : { id: 'c', actor: 'worker', holder: 'opaque-token', since: updated },
        },
      },
    }),
  );
  await page.route('**/api/v1/tasks/' + t.id + '/events?*', (r) =>
    r.fulfill({ contentType: 'application/json', body: '{"items":[' }),
  );
  await page.goto('/queue?queue=all');
  await expect(page.locator('a[data-task]')).toContainText('Entered 2d');
  await page.locator('a[data-task]').click();
  await expect(page.getByText('History unavailable or incomplete.')).toBeVisible();
  await expect(page.getByText(/Entered 2d/)).toBeVisible();
  await expect(page.getByText('Tests · pass')).toBeVisible();
  await expect(page.getByText(/Claim recorded by worker/)).toBeVisible();
  await expect(page.getByText(/opaque-token|Waiting on worker/)).toHaveCount(0);
  released = true;
  await emit({
    repo: t.repo,
    task: t.id,
    event: {
      ...check,
      kind: 'claim',
      id: 'release-c',
      seq: 1001,
      data: { action: 'release', id: 'c' },
    },
    developer: 'worker',
    clone: 'dev',
    receivedAt: updated,
  });
  await expect(page.getByText(/Claim recorded by worker/)).toHaveCount(0);
  await expect(page.getByText('Tests · pass')).toBeVisible();
});

test('revision-specific requests update the viewer queue and clear on cancellation', async ({
  signedIn: page,
  emit,
}) => {
  const t = { ...base, title: 'Review changes' };
  const review = {
    v: 1,
    state: t.state,
    status: 'waiting',
    reason: 'Review requested',
    waitingOn: 'sam',
    waitingOnViewer: true,
    waitingSince: entered,
    reviewRevision: 'a'.repeat(40),
    checks: [
      { stage: 'Tests', status: 'stale', evalId: check.data.id },
      { stage: 'Build', status: 'missing' },
    ],
  };
  let active = false;
  let release!: () => void;
  const stalled = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/tasks?*', (r) => r.fulfill({ json: { items: [t], next: null } }));
  await page.route('**/api/v1/tasks/' + t.id + '?*', async (r) => {
    if (!active) await stalled;
    await r.fulfill({ json: active ? { ...t, attention: review } : t });
  });
  await page.route('**/api/v1/tasks/' + t.id + '/events?*', (r) =>
    r.fulfill({ json: { items: [check], next: null } }),
  );
  await page.goto('/queue?queue=all');
  await expect(page.locator('a[data-task]')).toHaveCount(1);
  const change = async (value: string, seq: number) =>
    emit({
      repo: t.repo,
      task: t.id,
      developer: 'Ada',
      clone: 'dev',
      receivedAt: updated,
      event: {
        v: 1,
        id: 'review-' + seq,
        seq,
        kind: 'field',
        actor: 'Ada',
        time: updated,
        data: { name: 'reviewRequest', value },
      },
    });
  active = true;
  await change('opaque', 1001);
  await page.getByRole('button', { name: 'Waiting on me (1)' }).click();
  await expect(page.getByRole('button', { name: /^Blocked / })).toHaveCount(0);
  await page.locator('a[data-task]').click();
  await expect(page.getByText('Requested revision · ' + review.reviewRevision)).toBeVisible();
  await expect(page.getByText('Tests · Different revision')).toBeVisible();
  await expect(page.getByText('Build · No result')).toBeVisible();
  await page.getByRole('button', { name: 'View Tests result' }).click();
  await expect(page.getByText('Referenced by review request').locator('..')).toBeFocused();
  await expect(page.getByText(/Branch head/)).toHaveCount(0);
  active = false;
  await change('', 1002);
  try {
    await expect(page.getByText('Review requested')).toHaveCount(0);
  } finally {
    release();
  }
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Waiting on me (0)' })).toBeVisible();
  await expect(page.locator('a[data-task]')).toHaveCount(0);
});

test('a moving tip invalidates the open review without changing the historical verdict', async ({
  signedIn: page,
}) => {
  const start = new Date();
  await page.clock.install({ time: start });
  const revision = 'a'.repeat(40);
  const moved = 'b'.repeat(40);
  let head = revision;
  const response = () => ({
    ...base,
    attention: {
      v: 1,
      state: base.state,
      status: 'waiting',
      reason: 'Review requested',
      waitingOn: 'sam',
      waitingOnViewer: true,
      waitingSince: entered,
      reviewRevision: revision,
      checks: [{ stage: 'Tests', status: 'pass', evalId: check.data.id }],
      head,
      headObservedAt: start.toISOString(),
      headExpiresAt: new Date(+start + 90000).toISOString(),
      freshness: head === revision ? 'current' : 'stale',
    },
  });
  await page.route('**/api/v1/tasks?*', (r) =>
    r.fulfill({ json: { items: [response()], next: null } }),
  );
  await page.route('**/api/v1/tasks/' + base.id + '?*', (r) => r.fulfill({ json: response() }));
  await page.route('**/api/v1/tasks/' + base.id + '/events?*', (r) =>
    r.fulfill({
      json: { items: [{ ...check, data: { ...check.data, sha: revision } }], next: null },
    }),
  );
  await page.goto('/queue?queue=mine');
  const matches = page.getByText('Requested revision matches branch tip');
  const stale = page.getByText(/Branch changed/);
  await expect(matches).toBeVisible();
  head = moved;
  await page.clock.fastForward(21000);
  await expect(stale).toBeVisible();
  await page.locator('a[data-task]').click();
  await expect(page.getByText('Reported branch tip · ' + moved)).toBeVisible();
  head = revision;
  await page.clock.fastForward(21000);
  await expect(matches).toBeVisible();
  head = moved;
  await page.clock.fastForward(21000);
  await expect(stale).toBeVisible();
  await page.getByRole('button', { name: 'View Tests result' }).click();
  await expect(page.getByText('Referenced by review request').locator('..')).toBeFocused();
  await page.clock.fastForward(30000);
  await expect(page.getByText('Branch freshness unknown')).toBeVisible();
  await expect(page.getByText(/Reported branch tip/)).toHaveCount(0);
  await expect(page.getByText('Tests · pass', { exact: true })).toBeVisible();
  await expect(page.getByText('Waiting on sam')).toBeVisible();
});

test('workflow explains each blocked move without assigning the task', async ({
  signedIn: page,
}) => {
  const t = {
    ...base,
    openBlocking: 0,
    task: { state: base.state },
    guidance: {
      state: base.state,
      who: 'agent',
      action: 'review',
      partial: true,
      expiresAt: new Date(Date.now() + 90000).toISOString(),
      blockers: [
        { to: 'approved', reason: 'Missing review', next: 'Run code-review' },
        { to: 'merged', reason: 'Checks failed', next: 'Run tests' },
      ],
    },
  };
  const human = {
    ...t,
    id: 'human',
    title: 'Choose a release',
    guidance: { ...t.guidance, who: 'human', action: 'decide', blockers: [] },
  };
  await page.route('**/api/v1/tasks?*', (r) =>
    r.fulfill({ json: { items: [t, human], next: null } }),
  );
  await page.route('**/api/v1/tasks/' + t.id + '?*', (r) => r.fulfill({ json: t }));
  await page.goto('/queue');
  await page.getByRole('button', { name: 'Needs attention (2)' }).click();
  await expect(page.getByText('Human action required · decide')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Waiting on me (0)' })).toBeVisible();
  await page.getByRole('button', { name: 'Blocked steps (1)' }).click();
  const row = page.locator('a[data-task]');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Agent step · review');
  await expect(row).toContainText('Move to approved blocked · Missing review');
  await expect(row).toContainText('Run code-review');
  await row.click();
  await expect(page.getByText('Run tests', { exact: true })).toBeVisible();
  await expect(page.getByText('Some checks could not be verified')).toBeVisible();
});

test('workflow guidance expires and recovers without a task event', async ({ signedIn: page }) => {
  const start = new Date();
  await page.clock.install({ time: start });
  let expiry = start.getTime() + 10000;
  await page.route('**/api/v1/tasks?*', (r) =>
    r.fulfill({
      json: {
        items: [
          {
            ...base,
            guidance: {
              state: base.state,
              action: 'decide',
              who: 'human',
              partial: false,
              blockers: [],
              expiresAt: new Date(expiry).toISOString(),
            },
          },
        ],
        next: null,
      },
    }),
  );
  await page.goto('/queue?queue=attention');
  await expect(page.getByText('Human action required · decide')).toBeVisible();
  await page.clock.fastForward(12000);
  await expect(page.getByRole('button', { name: 'Needs attention (0)' })).toBeVisible();
  expiry += 60000;
  await page.clock.fastForward(20000);
  await expect(page.getByText('Human action required · decide')).toBeVisible();
});
