import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Readable } from 'node:stream';
import type { Writable } from 'node:stream';
import Fastify from 'fastify';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import * as oidc from 'openid-client';
import type { Config } from './config.ts';

export const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'";

const SESSION_COOKIE = 'rigui_sid';
const FLOW_COOKIE = 'rigui_flow';
const REFRESH_SKEW_MS = 30_000;
const FLOW_TTL_MS = 10 * 60_000;
const SWEEP_INTERVAL_MS = 60_000;

interface Session {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  lastSeen: number;
  subject: string;
  name: string;
  refreshing?: Promise<void>;
}

interface Flow {
  verifier: string;
  nonce: string;
  returnTo: string;
  created: number;
}

export interface AppOptions {
  /** true for default logging, false for none, or a destination stream (tests). */
  logger?: boolean | Writable;
  /** Clock in ms; injectable so tests need not wait. */
  now?: () => number;
  /** Period of the expiry sweep in ms (default 60s). */
  sweepIntervalMs?: number;
}

declare module 'fastify' {
  interface FastifyInstance {
    /** Sizes of the in-memory maps (for tests and diagnostics). */
    bounds(): { sessions: number; flows: number };
  }
}

class AuthUnavailable extends Error {}
class SessionGone extends Error {}

export async function buildApp(config: Config, opts: AppOptions = {}): Promise<FastifyInstance> {
  const loggerOpt = opts.logger ?? false;
  const app = Fastify({
    logger:
      loggerOpt === false
        ? false
        : {
            level: 'info',
            // Never log query strings: the callback URL carries the authorization code.
            serializers: {
              req: (req: FastifyRequest) => ({ method: req.method, path: req.url.split('?')[0] }),
            },
            ...(loggerOpt === true ? {} : { stream: loggerOpt }),
          },
    // Open SSE streams would otherwise hold shutdown for up to 15 minutes.
    forceCloseConnections: true,
  });

  const now = opts.now ?? Date.now;
  const sessions = new Map<string, Session>();
  const flows = new Map<string, Flow>();
  let oidcConfig: oidc.Configuration | undefined;

  await app.register(fastifyCookie);

  // ---- helpers -----------------------------------------------------------
  const problem = (reply: FastifyReply, status: number, code: string, title: string, detail?: string) =>
    reply
      .code(status)
      .type('application/problem+json')
      .send({ type: 'about:blank', title, status, code, ...(detail ? { detail } : {}) });

  const cookieOpts = (maxAge?: number) => ({
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: config.cookieSecure,
    ...(maxAge === undefined ? {} : { maxAge }),
  });

  async function getOidc(): Promise<oidc.Configuration> {
    if (oidcConfig) return oidcConfig;
    if (config.issuer.startsWith('http:') && !config.allowInsecure) {
      app.log.error('OIDC issuer uses http: set OIDC_ALLOW_INSECURE=true to permit it (tests only)');
      throw new AuthUnavailable('insecure issuer');
    }
    try {
      const found = await oidc.discovery(
        new URL(config.issuer),
        config.clientId,
        config.clientSecret ? { client_secret: config.clientSecret } : undefined,
        config.clientSecret ? undefined : oidc.None(),
        config.allowInsecure ? { execute: [oidc.allowInsecureRequests] } : undefined,
      );
      oidcConfig = found;
      return found;
    } catch (err) {
      app.log.error({ err: (err as Error).message }, 'OIDC discovery failed');
      throw new AuthUnavailable('discovery failed');
    }
  }

  const redirectUri = () => `${config.publicUrl}/auth/callback`;

  const idleMs = config.sessionIdleTtlSeconds * 1000;

  function sweep() {
    const t = now();
    for (const [k, f] of flows) if (t - f.created > FLOW_TTL_MS) flows.delete(k);
    for (const [k, s] of sessions) if (t - s.lastSeen > idleMs) sessions.delete(k);
  }

  const sweeper = setInterval(sweep, opts.sweepIntervalMs ?? SWEEP_INTERVAL_MS);
  sweeper.unref();
  app.addHook('onClose', async () => clearInterval(sweeper));
  app.decorate('bounds', () => ({ sessions: sessions.size, flows: flows.size }));

  function safeReturnTo(v: unknown): string {
    if (typeof v !== 'string') return '/';
    if (!v.startsWith('/') || v.startsWith('//') || v.includes('\\')) return '/';
    if (/[\x00-\x1f]/.test(v)) return '/';
    return v;
  }

  // ---- global headers ----------------------------------------------------
  app.addHook('onSend', async (_req, reply) => {
    reply.header('Content-Security-Policy', CSP);
    reply.header('X-Content-Type-Options', 'nosniff');
  });

  // ---- public routes -----------------------------------------------------
  app.get('/healthz', async () => ({ status: 'ok', version: config.appVersion }));

  // ---- auth --------------------------------------------------------------
  app.get('/auth/login', async (req, reply) => {
    let cfg: oidc.Configuration;
    try {
      cfg = await getOidc();
    } catch {
      return problem(reply, 503, 'AUTH_UNAVAILABLE', 'Sign-in is unavailable');
    }
    sweep();
    // Evict the oldest pending flows (Map keeps insertion order) to make room.
    while (flows.size >= config.loginFlowMax) flows.delete(flows.keys().next().value!);
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    flows.set(state, {
      verifier,
      nonce,
      returnTo: safeReturnTo((req.query as Record<string, unknown>).returnTo),
      created: now(),
    });
    const target = oidc.buildAuthorizationUrl(cfg, {
      redirect_uri: redirectUri(),
      scope: config.scopes,
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
    });
    reply.setCookie(FLOW_COOKIE, state, cookieOpts(FLOW_TTL_MS / 1000));
    return reply.redirect(target.href);
  });

  app.get('/auth/callback', async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    const state = q.state;
    const flow = state ? flows.get(state) : undefined;
    const flowCookie = req.cookies[FLOW_COOKIE];
    if (!state || !flow || flowCookie !== state) {
      return problem(reply, 400, 'INVALID_STATE', 'Sign-in state did not match');
    }
    flows.delete(state);
    reply.clearCookie(FLOW_COOKIE, { path: '/' });
    if (now() - flow.created > FLOW_TTL_MS) {
      return problem(reply, 400, 'INVALID_STATE', 'Sign-in expired');
    }
    if (q.error) return problem(reply, 400, 'AUTH_DENIED', 'Sign-in was not completed');

    let cfg: oidc.Configuration;
    try {
      cfg = await getOidc();
    } catch {
      return problem(reply, 503, 'AUTH_UNAVAILABLE', 'Sign-in is unavailable');
    }
    let tokens;
    try {
      const current = new URL(`${redirectUri()}${req.url.slice(req.url.indexOf('?'))}`);
      tokens = await oidc.authorizationCodeGrant(cfg, current, {
        pkceCodeVerifier: flow.verifier,
        expectedState: state,
        expectedNonce: flow.nonce,
        idTokenExpected: true,
      });
    } catch (err) {
      app.log.warn({ err: (err as Error).message }, 'authorization code exchange failed');
      return problem(reply, 400, 'AUTH_FAILED', 'Sign-in could not be completed');
    }
    const claims = tokens.claims();
    const subject = claims?.sub;
    if (!subject) return problem(reply, 400, 'AUTH_FAILED', 'Sign-in could not be completed');
    const expiresIn = tokens.expiresIn();
    const id = randomBytes(32).toString('base64url');
    sessions.set(id, {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: expiresIn === undefined ? Infinity : Date.now() + expiresIn * 1000,
      lastSeen: now(),
      subject,
      name: String(claims.name ?? claims.preferred_username ?? subject),
    });
    reply.setCookie(SESSION_COOKIE, id, cookieOpts());
    return reply.redirect(flow.returnTo);
  });

  const sessionOf = (req: FastifyRequest): { id: string; session: Session } | undefined => {
    const id = req.cookies[SESSION_COOKIE];
    const session = id ? sessions.get(id) : undefined;
    if (!id || !session) return undefined;
    const t = now();
    if (t - session.lastSeen > idleMs) {
      sessions.delete(id);
      return undefined;
    }
    session.lastSeen = t;
    return { id, session };
  };

  app.get('/auth/me', async (req, reply) => {
    const found = sessionOf(req);
    if (!found) return problem(reply, 401, 'NO_SESSION', 'Not signed in');
    reply.header('Cache-Control', 'no-store');
    return { subject: found.session.subject, name: found.session.name };
  });

  // The logout form posts urlencoded; the body is ignored.
  app.addContentTypeParser('application/x-www-form-urlencoded', (_req, _payload, done) => done(null, undefined));

  app.post('/auth/logout', async (req, reply) => {
    const found = sessionOf(req);
    if (found) sessions.delete(found.id);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    if (oidcConfig) {
      const endpoint = oidcConfig.serverMetadata().end_session_endpoint;
      if (endpoint) {
        // No id_token_hint: ID tokens never reach the browser.
        const target = oidc.buildEndSessionUrl(oidcConfig, {
          client_id: config.clientId,
          post_logout_redirect_uri: config.publicUrl,
        });
        return reply.redirect(target.href, 303);
      }
    }
    return reply.redirect('/auth/login', 303);
  });

  // ---- /api proxy --------------------------------------------------------
  app.addHook('onRequest', async (req, reply) => {
    if (isApiPath(req.url) && req.method !== 'GET' && req.method !== 'HEAD') {
      return problem(reply, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed').header('Allow', 'GET, HEAD');
    }
  });

  async function freshAccessToken(id: string, session: Session): Promise<string | undefined> {
    if (session.expiresAt - Date.now() > REFRESH_SKEW_MS) return session.accessToken;
    if (!session.refreshing) {
      session.refreshing = (async () => {
        if (!session.refreshToken) throw new SessionGone();
        const cfg = await getOidc();
        const t = await oidc.refreshTokenGrant(cfg, session.refreshToken);
        session.accessToken = t.access_token;
        if (t.refresh_token) session.refreshToken = t.refresh_token;
        const exp = t.expiresIn();
        session.expiresAt = exp === undefined ? Infinity : Date.now() + exp * 1000;
      })().finally(() => {
        session.refreshing = undefined;
      });
    }
    try {
      await session.refreshing;
      return session.accessToken;
    } catch (err) {
      if (err instanceof SessionGone || (err instanceof oidc.ResponseBodyError && err.error === 'invalid_grant')) {
        sessions.delete(id);
        return undefined;
      }
      throw err;
    }
  }

  const FORWARD_REQ = ['accept', 'accept-language', 'if-none-match', 'if-modified-since', 'last-event-id'];
  const FORWARD_RES = ['content-type', 'cache-control', 'etag', 'last-modified', 'vary', 'content-language'];

  async function proxy(req: FastifyRequest, reply: FastifyReply) {
    const found = sessionOf(req);
    if (!found) return problem(reply, 401, 'NO_SESSION', 'Not signed in');
    let token: string | undefined;
    try {
      token = await freshAccessToken(found.id, found.session);
    } catch (err) {
      app.log.error({ err: (err as Error).message }, 'token refresh failed');
      return problem(reply, 503, 'AUTH_UNAVAILABLE', 'Sign-in is unavailable');
    }
    if (!token) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return problem(reply, 401, 'SESSION_EXPIRED', 'Session expired');
    }

    const rest = new URL(req.url.slice('/api'.length) || '/', 'http://x');
    const base = new URL(config.righqUrl);
    const target = `${base.origin}${base.pathname.replace(/\/+$/, '')}${rest.pathname}${rest.search}`;

    const headers: Record<string, string> = { authorization: `Bearer ${token}`, 'accept-encoding': 'identity' };
    for (const h of FORWARD_REQ) {
      const v = req.headers[h];
      if (typeof v === 'string') headers[h] = v;
    }
    const ac = new AbortController();
    reply.raw.on('close', () => {
      if (!reply.raw.writableFinished) ac.abort();
    });

    let upstream: Response;
    try {
      upstream = await fetch(target, { method: req.method, headers, signal: ac.signal, redirect: 'manual' });
    } catch (err) {
      if (ac.signal.aborted) return reply;
      app.log.error({ err: (err as Error).message }, 'rig-hq request failed');
      return problem(reply, 502, 'UPSTREAM_UNAVAILABLE', 'rig-hq is unreachable');
    }
    reply.code(upstream.status);
    for (const h of FORWARD_RES) {
      const v = upstream.headers.get(h);
      if (v !== null) reply.header(h, v);
    }
    if (!upstream.body || req.method === 'HEAD') {
      void upstream.body?.cancel();
      return reply.send();
    }
    const stream = Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream);
    stream.on('error', () => reply.raw.destroy());
    return reply.send(stream);
  }

  app.route({ method: ['GET', 'HEAD'], url: '/api', handler: proxy });
  app.route({ method: ['GET', 'HEAD'], url: '/api/*', handler: proxy });

  // ---- static + SPA fallback ----------------------------------------------
  const haveStatic = existsSync(config.staticDir);
  if (haveStatic) {
    await app.register(fastifyStatic, {
      root: config.staticDir,
      index: 'index.html',
      wildcard: true,
      setHeaders(res, path) {
        const rel = path.slice(config.staticDir.length).replace(/\\/g, '/');
        res.header(
          'Cache-Control',
          /^\/assets\//.test(rel) ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0];
    const wantsHtml = (req.headers.accept ?? '').includes('text/html');
    const spa =
      haveStatic &&
      (req.method === 'GET' || req.method === 'HEAD') &&
      wantsHtml &&
      !isApiPath(path) &&
      !/^\/auth(\/|$)/.test(path);
    if (spa) {
      return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
    }
    return problem(reply, 404, 'NOT_FOUND', 'Not found');
  });

  return app;
}

function isApiPath(url: string): boolean {
  const p = url.split('?')[0];
  return p === '/api' || p.startsWith('/api/');
}
