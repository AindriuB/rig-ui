import { afterEach, describe, expect, it } from 'vitest';
import { Client, logCapture, startHarness } from './helpers.ts';
import type { Harness } from './helpers.ts';
import { loadConfig } from '../src/config.ts';
import { CSP } from '../src/app.ts';

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

const SECRETS = /access-\d+|refresh-[0-9a-f]+|eyJ[A-Za-z0-9_-]+\./;

describe('session and cookie (AC1)', () => {
  it('sets an HttpOnly Lax cookie holding only the session id', async () => {
    h = await startHarness({ cookieSecure: true });
    const c = new Client(h);
    const start = await c.fetch('/auth/login');
    const { code, state } = h.issuer.issueCode(start.headers.get('location')!);
    const cb = await c.fetch(`/auth/callback?code=${code}&state=${state}`);
    const sid = cb.headers.getSetCookie().find((s) => s.startsWith('rigui_sid='))!;
    expect(sid).toMatch(/HttpOnly/i);
    expect(sid).toMatch(/SameSite=Lax/i);
    expect(sid).toMatch(/Path=\//);
    expect(sid).toMatch(/Secure/i);
    expect(sid.split(';')[0].slice('rigui_sid='.length)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('omits Secure when COOKIE_SECURE=false', async () => {
    h = await startHarness();
    const c = new Client(h);
    const start = await c.fetch('/auth/login');
    const { code, state } = h.issuer.issueCode(start.headers.get('location')!);
    const cb = await c.fetch(`/auth/callback?code=${code}&state=${state}`);
    const sid = cb.headers.getSetCookie().find((s) => s.startsWith('rigui_sid='))!;
    expect(sid).not.toMatch(/Secure/i);
  });

  it('never exposes a token in any response', async () => {
    h = await startHarness();
    const c = new Client(h);
    const start = await c.fetch('/auth/login');
    const { code, state } = h.issuer.issueCode(start.headers.get('location')!);
    const cb = await c.fetch(`/auth/callback?code=${code}&state=${state}`);
    const me = await c.fetch('/auth/me');
    const api = await c.fetch('/api/v1/tasks?repo=a');
    for (const r of [start, cb, me, api]) {
      const text = [...r.headers].map(([k, v]) => `${k}: ${v}`).join('\n') + (await r.clone().text());
      expect(text).not.toMatch(SECRETS);
    }
    expect(await me.json()).toEqual({ subject: 'user-1', name: 'Ada Lovelace' });
  });

  it('GET /auth/me is 401 NO_SESSION without a session', async () => {
    h = await startHarness();
    const r = await new Client(h).fetch('/auth/me');
    expect(r.status).toBe(401);
    expect(r.headers.get('content-type')).toContain('application/problem+json');
    expect((await r.json()).code).toBe('NO_SESSION');
  });

  it('logout deletes the session and clears the cookie', async () => {
    h = await startHarness();
    const c = new Client(h);
    await c.login();
    const oldSid = c.cookies.get('rigui_sid')!;
    expect(oldSid).toBeTruthy();
    const out = await c.fetch('/auth/logout', { method: 'POST' });
    expect(out.status).toBe(303);
    expect(out.headers.get('location')).toBe('/auth/login');
    expect(c.cookies.has('rigui_sid')).toBe(false);
    expect((await c.fetch('/auth/me')).status).toBe(401);
    // Replay the old cookie: the server must have dropped the session itself.
    const replay = await fetch(`${h.base}/auth/me`, { headers: { cookie: `rigui_sid=${oldSid}` } });
    expect(replay.status).toBe(401);
    expect(h.app.bounds().sessions).toBe(0);
  });

  it('logout redirects to the issuer end-session endpoint without an id_token_hint', async () => {
    h = await startHarness();
    h.issuer.withEndSession = true;
    const c = new Client(h);
    await c.login();
    const out = await c.fetch('/auth/logout', { method: 'POST' });
    expect(out.status).toBe(303);
    const loc = new URL(out.headers.get('location')!);
    expect(loc.pathname).toBe('/logout');
    expect(loc.searchParams.has('id_token_hint')).toBe(false);
  });
});

describe('logout form post (AC12)', () => {
  it('accepts a urlencoded body, ignores it and deletes the session', async () => {
    h = await startHarness();
    const c = new Client(h);
    await c.login();
    const out = await c.fetch('/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'a=b',
    });
    expect(out.status).toBe(303);
    expect((await c.fetch('/auth/me')).status).toBe(401);
  });
});

describe('login flow (AC2)', () => {
  it('uses PKCE S256 with state and nonce, and returns to a relative path', async () => {
    h = await startHarness();
    const c = new Client(h);
    const start = await c.fetch('/auth/login?returnTo=/flow/x');
    expect(start.status).toBe(302);
    const q = new URL(start.headers.get('location')!).searchParams;
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.get('code_challenge')).toBeTruthy();
    expect(q.get('state')).toBeTruthy();
    expect(q.get('nonce')).toBeTruthy();
    expect(q.get('scope')).toBe('openid profile offline_access rig.read');
    const { code, state } = h.issuer.issueCode(start.headers.get('location')!);
    const cb = await c.fetch(`/auth/callback?code=${code}&state=${state}`);
    expect(cb.status).toBe(302);
    expect(cb.headers.get('location')).toBe('/flow/x');
  });

  it('rejects a callback whose state does not match with 400', async () => {
    h = await startHarness();
    const c = new Client(h);
    const start = await c.fetch('/auth/login');
    const { code } = h.issuer.issueCode(start.headers.get('location')!);
    const cb = await c.fetch(`/auth/callback?code=${code}&state=wrong`);
    expect(cb.status).toBe(400);
    expect(c.cookies.has('rigui_sid')).toBe(false);
  });

  it('rejects a callback without the flow cookie with 400', async () => {
    h = await startHarness();
    const c = new Client(h);
    const start = await c.fetch('/auth/login');
    const { code, state } = h.issuer.issueCode(start.headers.get('location')!);
    const other = new Client(h);
    expect((await other.fetch(`/auth/callback?code=${code}&state=${state}`)).status).toBe(400);
  });

  it.each(['https://x', '//x', '/\\x'])('redirects to / for returnTo %s', async (rt) => {
    h = await startHarness();
    const c = new Client(h);
    expect(await c.login(rt)).toBe('/');
  });
});

describe('/api proxy (AC3, AC4)', () => {
  it('401 NO_SESSION without a session', async () => {
    h = await startHarness();
    const r = await new Client(h).fetch('/api/v1/tasks?repo=a');
    expect(r.status).toBe(401);
    expect(r.headers.get('content-type')).toContain('application/problem+json');
    expect((await r.json()).code).toBe('NO_SESSION');
    expect(h.righq.requests).toHaveLength(0);
  });

  it('forwards with the bearer token, no cookie, and passes the response through', async () => {
    h = await startHarness();
    const c = new Client(h);
    await c.login();
    const r = await c.fetch('/api/v1/tasks?repo=a', { headers: { authorization: 'Bearer evil' } });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await r.text()).toBe('{"tasks":[{"id":"t-1"}]}');
    const up = h.righq.requests.at(-1)!;
    expect(up.method).toBe('GET');
    expect(up.url).toBe('/v1/tasks?repo=a');
    expect(up.headers.authorization).toMatch(/^Bearer access-1$/);
    expect(up.headers.cookie).toBeUndefined();
  });

  it('passes an upstream error status through', async () => {
    h = await startHarness();
    const c = new Client(h);
    await c.login();
    const r = await c.fetch('/api/v1/nope');
    expect(r.status).toBe(404);
    expect(r.headers.get('content-type')).toBe('application/problem+json');
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s on /api/* is 405 and never forwarded', async (method) => {
    h = await startHarness();
    const c = new Client(h);
    await c.login();
    const r = await c.fetch('/api/v1/tasks', { method, body: '{}', headers: { 'content-type': 'application/json' } });
    expect(r.status).toBe(405);
    expect((await r.json()).code).toBe('METHOD_NOT_ALLOWED');
    expect(h.righq.requests).toHaveLength(0);
  });
});

describe('token refresh (AC5, AC6)', () => {
  it('refreshes once for five concurrent requests and stores the rotated token', async () => {
    h = await startHarness();
    h.issuer.expiresIn = 10; // inside the 30s skew, and again after each refresh
    const c = new Client(h);
    await c.login();
    h.issuer.refreshDelayMs = 100;
    const rs = await Promise.all(Array.from({ length: 5 }, () => c.fetch('/api/v1/tasks?repo=a')));
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(h.issuer.refreshCalls).toBe(1);
    expect(h.righq.requests.every((r) => r.headers.authorization === 'Bearer access-2')).toBe(true);
    // The rotated refresh token is stored: the spent one is rejected by the mock,
    // so a second refresh only succeeds if the new token was kept.
    const again = await c.fetch('/api/v1/tasks?repo=a');
    expect(again.status).toBe(200);
    expect(h.issuer.refreshCalls).toBe(2);
    expect(h.righq.requests.at(-1)!.headers.authorization).toBe('Bearer access-3');
  });

  it('does not refresh while the token is comfortably valid', async () => {
    h = await startHarness();
    const c = new Client(h);
    await c.login();
    await c.fetch('/api/v1/tasks?repo=a');
    expect(h.issuer.refreshCalls).toBe(0);
  });

  it('deletes the session and answers SESSION_EXPIRED on invalid_grant', async () => {
    h = await startHarness();
    h.issuer.expiresIn = 10;
    const c = new Client(h);
    await c.login();
    h.issuer.refreshMode = 'invalid_grant';
    const r = await c.fetch('/api/v1/tasks?repo=a');
    expect(r.status).toBe(401);
    expect((await r.json()).code).toBe('SESSION_EXPIRED');
    expect(h.righq.requests).toHaveLength(0);
    c.cookies.set('rigui_sid', 'x');
    expect((await c.fetch('/auth/me')).status).toBe(401);
  });
});

describe('event stream (AC7)', () => {
  it('streams frames unbuffered, forwards resume headers and aborts upstream on close', async () => {
    h = await startHarness();
    const c = new Client(h);
    await c.login();
    const ac = new AbortController();
    const r = await c.fetch('/api/v1/events/stream?since=5', {
      headers: { 'last-event-id': '41', accept: 'text/event-stream' },
      signal: ac.signal,
    });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('text/event-stream');
    const reader = r.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain('id: 1');
    // the mock has not ended the response yet
    expect(h.righq.streamClosed).toBe(false);
    const up = h.righq.requests.at(-1)!;
    expect(up.url).toBe('/v1/events/stream?since=5');
    expect(up.headers['last-event-id']).toBe('41');
    h.righq.streamRes!.write(': keepalive\n\n');
    const second = await reader.read();
    expect(new TextDecoder().decode(second.value)).toContain('keepalive');
    ac.abort();
    await reader.cancel().catch(() => undefined);
    await vi_waitFor(() => h!.righq.streamClosed);
  });
});

async function vi_waitFor(cond: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('condition not met');
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe('static serving (AC8, AC9)', () => {
  const html = { headers: { accept: 'text/html' } };

  it('serves assets as immutable', async () => {
    h = await startHarness();
    const r = await new Client(h).fetch('/assets/app-abc123.js');
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('immutable');
  });

  it('serves index.html and the SPA fallback with no-cache', async () => {
    h = await startHarness();
    const c = new Client(h);
    for (const p of ['/', '/index.html', '/flow/x']) {
      const r = await c.fetch(p, html);
      expect(r.status).toBe(200);
      expect(r.headers.get('cache-control')).toBe('no-cache');
      expect(await r.text()).toContain('<title>rig-ui</title>');
    }
  });

  it('never falls back to index.html for /api or /auth', async () => {
    h = await startHarness();
    const c = new Client(h);
    const auth = await c.fetch('/auth/nope', html);
    expect(auth.status).toBe(404);
    expect(auth.headers.get('content-type')).toContain('application/problem+json');
    const api = await c.fetch('/api/v1/x', html);
    expect(api.status).toBe(401);
    expect(await api.text()).not.toContain('<title>');
  });

  it('puts the CSP and nosniff on every kind of response', async () => {
    h = await startHarness();
    const c = new Client(h);
    await c.login();
    for (const [p, init] of [
      ['/healthz', {}],
      ['/', html],
      ['/assets/app-abc123.js', {}],
      ['/api/v1/tasks?repo=a', {}],
      ['/api/v1/tasks', { method: 'POST' }],
      ['/auth/me', {}],
      ['/missing', {}],
    ] as const) {
      const r = await c.fetch(p, init);
      expect(r.headers.get('content-security-policy'), p).toBe(CSP);
      expect(r.headers.get('x-content-type-options'), p).toBe('nosniff');
    }
  });

  it('answers /healthz with the version and needs no session', async () => {
    h = await startHarness();
    const r = await new Client(h).fetch('/healthz');
    expect(await r.json()).toEqual({ status: 'ok', version: 'test' });
  });
});

describe('configuration (AC10)', () => {
  const ok = {
    OIDC_ISSUER: 'https://auth.local',
    OIDC_CLIENT_ID: 'rig-ui',
    PUBLIC_URL: 'https://rig-ui.local',
    RIGHQ_URL: 'http://rig.local',
  };

  it.each(['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'PUBLIC_URL', 'RIGHQ_URL'])('names %s when it is missing', (name) => {
    const env: Record<string, string | undefined> = { ...ok };
    delete env[name];
    expect(() => loadConfig(env)).toThrow(name);
  });

  it('applies defaults', () => {
    const c = loadConfig(ok);
    expect(c).toMatchObject({
      port: 8080,
      cookieSecure: true,
      allowInsecure: false,
      appVersion: 'dev',
      scopes: 'openid profile offline_access rig.read',
    });
    expect(c.clientSecret).toBeUndefined();
    expect(c.sessionIdleTtlSeconds).toBe(2592000);
    expect(c.loginFlowMax).toBe(1000);
  });

  it.each(['SESSION_IDLE_TTL_SECONDS', 'LOGIN_FLOW_MAX'])('rejects a non-positive-integer %s naming it', (name) => {
    for (const bad of ['0', '-5', '1.5', 'abc', '10s']) {
      expect(() => loadConfig({ ...ok, [name]: bad })).toThrow(name);
    }
    expect(() => loadConfig({ ...ok, [name]: '7' })).not.toThrow();
  });

  it('exits non-zero naming RIGHQ_URL when the process starts without it', async () => {
    const { spawnSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
    const env: Record<string, string> = { PATH: process.env.PATH ?? '', ...ok };
    delete (env as Record<string, string | undefined>).RIGHQ_URL;
    const r = spawnSync(process.execPath, ['--experimental-strip-types', entry], { env, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('RIGHQ_URL');
  });
});

describe('lazy issuer discovery (AC12, AC13)', () => {
  it('starts with an unreachable issuer and recovers without a restart', async () => {
    h = await startHarness();
    h.issuer.up = false;
    const c = new Client(h);
    expect((await c.fetch('/healthz')).status).toBe(200);
    const down = await c.fetch('/auth/login');
    expect(down.status).toBe(503);
    expect(down.headers.get('content-type')).toContain('application/problem+json');
    expect((await down.json()).code).toBe('AUTH_UNAVAILABLE');
    h.issuer.up = true;
    expect((await c.fetch('/auth/login')).status).toBe(302);
  });

  it('refuses an http issuer by default and names OIDC_ALLOW_INSECURE in the log', async () => {
    const log = logCapture();
    h = await startHarness({ allowInsecure: false }, log.stream);
    const r = await new Client(h).fetch('/auth/login');
    expect(r.status).toBe(503);
    expect((await r.json()).code).toBe('AUTH_UNAVAILABLE');
    expect(log.lines.join('')).toContain('OIDC_ALLOW_INSECURE');
  });

  it('does not log tokens or the authorization code', async () => {
    const log = logCapture();
    h = await startHarness({}, log.stream);
    const c = new Client(h);
    await c.login();
    await c.fetch('/api/v1/tasks?repo=a');
    const all = log.lines.join('');
    expect(all).not.toMatch(SECRETS);
    expect(all).not.toContain('code=');
  });
});

describe('bounded in-memory state (AC14, AC15)', () => {
  const DAY = 86_400_000;

  it('expires an idle session, restarts the idle period on each request, and sweeps untouched ones', async () => {
    let t = 1_000_000;
    h = await startHarness({ sessionIdleTtlSeconds: 30 * 86400 }, undefined, { now: () => t, sweepIntervalMs: 20 });
    const c = new Client(h);
    await c.login();
    t += 29 * DAY;
    expect((await c.fetch('/auth/me')).status).toBe(200); // restarts the idle period
    t += 29 * DAY; // 58 days since login, 29 since the last request
    expect((await c.fetch('/auth/me')).status).toBe(200);
    t += 31 * DAY;
    const gone = await c.fetch('/auth/me');
    expect(gone.status).toBe(401);
    expect((await gone.json()).code).toBe('NO_SESSION');
    expect(h.app.bounds().sessions).toBe(0);

    // a second session that no request touches is removed by the sweep
    const d = new Client(h);
    await d.login();
    expect(h.app.bounds().sessions).toBe(1);
    t += 31 * DAY;
    await vi_waitFor(() => h!.app.bounds().sessions === 0);
  });

  it('expires flows after 10 minutes and the sweep removes them', async () => {
    let t = 1_000_000;
    h = await startHarness({}, undefined, { now: () => t, sweepIntervalMs: 20 });
    const c = new Client(h);
    const start = await c.fetch('/auth/login');
    const { code, state } = h.issuer.issueCode(start.headers.get('location')!);
    expect(h.app.bounds().flows).toBe(1);
    t += 11 * 60_000;
    await vi_waitFor(() => h!.app.bounds().flows === 0);
    expect((await c.fetch(`/auth/callback?code=${code}&state=${state}`)).status).toBe(400);
  });

  it('caps pending flows at LOGIN_FLOW_MAX, evicting the oldest', async () => {
    h = await startHarness({ loginFlowMax: 2 });
    const a = new Client(h);
    const b = new Client(h);
    const c = new Client(h);
    const sa = await a.fetch('/auth/login');
    const sb = await b.fetch('/auth/login');
    const sc = await c.fetch('/auth/login');
    expect(h.app.bounds().flows).toBe(2);
    const ia = h.issuer.issueCode(sa.headers.get('location')!);
    const ic = h.issuer.issueCode(sc.headers.get('location')!);
    expect((await a.fetch(`/auth/callback?code=${ia.code}&state=${ia.state}`)).status).toBe(400);
    expect((await c.fetch(`/auth/callback?code=${ic.code}&state=${ic.state}`)).status).toBe(302);
    expect(sb.status).toBe(302);
  });
});
