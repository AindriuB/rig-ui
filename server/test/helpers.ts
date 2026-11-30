import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/app.ts';
import type { AppOptions } from '../src/app.ts';
import type { Config } from '../src/config.ts';
import type { FastifyInstance } from 'fastify';

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

function listen(server: Server, port = 0): Promise<number> {
  return new Promise((res) => server.listen(port, '127.0.0.1', () => res((server.address() as AddressInfo).port)));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((res) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => res(d));
  });
}

export class MockIssuer {
  server!: Server;
  port = 0;
  up = true;
  refreshCalls = 0;
  refreshMode: 'ok' | 'invalid_grant' = 'ok';
  refreshDelayMs = 0;
  expiresIn = 3600;
  withEndSession = false;
  lastAuthRequest?: URLSearchParams;
  codes = new Map<string, { challenge: string; nonce: string }>();
  refreshTokens = new Set<string>();
  accessSeq = 0;
  private key = generateKeyPairSync('rsa', { modulusLength: 2048 });

  get url() {
    return `http://127.0.0.1:${this.port}`;
  }

  async start(port = 0) {
    this.server = createServer((req, res) => void this.handle(req, res));
    this.port = await listen(this.server, port);
    return this;
  }

  stop() {
    this.server.closeAllConnections();
    return new Promise<void>((r) => this.server.close(() => r()));
  }

  idToken(nonce: string): string {
    const header = b64(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }));
    const now = Math.floor(Date.now() / 1000);
    const payload = b64(
      JSON.stringify({
        iss: this.url,
        aud: 'rig-ui',
        sub: 'user-1',
        name: 'Ada Lovelace',
        nonce,
        iat: now,
        exp: now + 3600,
      }),
    );
    const sig = createSign('RSA-SHA256').update(`${header}.${payload}`).sign(this.key.privateKey);
    return `${header}.${payload}.${b64(sig)}`;
  }

  private json(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', this.url);
    if (!this.up) return void req.socket.destroy();
    if (url.pathname === '/.well-known/openid-configuration') {
      return this.json(res, 200, {
        issuer: this.url,
        authorization_endpoint: `${this.url}/authorize`,
        token_endpoint: `${this.url}/token`,
        jwks_uri: `${this.url}/jwks`,
        id_token_signing_alg_values_supported: ['RS256'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
        ...(this.withEndSession ? { end_session_endpoint: `${this.url}/logout` } : {}),
      });
    }
    if (url.pathname === '/jwks') {
      const jwk = this.key.publicKey.export({ format: 'jwk' });
      return this.json(res, 200, { keys: [{ ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' }] });
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      const form = new URLSearchParams(await readBody(req));
      if (form.get('grant_type') === 'authorization_code') {
        const rec = this.codes.get(form.get('code') ?? '');
        const verifier = form.get('code_verifier') ?? '';
        const challenge = createHash('sha256').update(verifier).digest('base64url');
        if (!rec || rec.challenge !== challenge) return this.json(res, 400, { error: 'invalid_grant' });
        this.codes.delete(form.get('code')!);
        return this.json(res, 200, this.tokenResponse(rec.nonce));
      }
      if (form.get('grant_type') === 'refresh_token') {
        this.refreshCalls++;
        if (this.refreshDelayMs) await new Promise((r) => setTimeout(r, this.refreshDelayMs));
        const rt = form.get('refresh_token') ?? '';
        if (this.refreshMode === 'invalid_grant' || !this.refreshTokens.has(rt)) {
          return this.json(res, 400, { error: 'invalid_grant' });
        }
        this.refreshTokens.delete(rt);
        return this.json(res, 200, this.tokenResponse(undefined));
      }
    }
    this.json(res, 404, { error: 'not_found' });
  }

  private tokenResponse(nonce: string | undefined) {
    const refresh = `refresh-${randomBytes(6).toString('hex')}`;
    this.refreshTokens.add(refresh);
    return {
      token_type: 'Bearer',
      access_token: `access-${++this.accessSeq}`,
      refresh_token: refresh,
      expires_in: this.expiresIn,
      ...(nonce === undefined ? {} : { id_token: this.idToken(nonce) }),
    };
  }

  /** Complete the "user" step: register a code for the authorize request the BFF produced. */
  issueCode(authorizeUrl: string): { code: string; state: string } {
    const q = new URL(authorizeUrl).searchParams;
    this.lastAuthRequest = q;
    const code = randomBytes(8).toString('hex');
    this.codes.set(code, { challenge: q.get('code_challenge') ?? '', nonce: q.get('nonce') ?? '' });
    return { code, state: q.get('state') ?? '' };
  }
}

export interface UpstreamRequest {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
}

export class MockRigHq {
  server!: Server;
  port = 0;
  requests: UpstreamRequest[] = [];
  streamClosed = false;
  streamRes?: ServerResponse;
  streamOpened?: () => void;

  get url() {
    return `http://127.0.0.1:${this.port}`;
  }

  async start() {
    this.server = createServer((req, res) => {
      this.requests.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers });
      if ((req.url ?? '').startsWith('/v1/events/stream')) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        res.write('id: 1\ndata: {"hello":true}\n\n');
        this.streamRes = res;
        res.on('close', () => (this.streamClosed = true));
        this.streamOpened?.();
        return;
      }
      if (req.url === '/v1/tasks?repo=a') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', etag: '"abc"' });
        return void res.end('{"tasks":[{"id":"t-1"}]}');
      }
      res.writeHead(404, { 'content-type': 'application/problem+json' });
      res.end('{"code":"NOT_FOUND"}');
    });
    this.port = await listen(this.server);
    return this;
  }

  stop() {
    this.server.closeAllConnections();
    return new Promise<void>((r) => this.server.close(() => r()));
  }
}

export function makeStaticDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'rigui-static-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>rig-ui</title>');
  writeFileSync(join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  return dir;
}

export function logCapture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(String(chunk));
      cb();
    },
  });
  return { stream, lines };
}

export interface Harness {
  app: FastifyInstance;
  base: string;
  issuer: MockIssuer;
  righq: MockRigHq;
  config: Config;
  close(): Promise<void>;
}

export async function startHarness(over: Partial<Config> = {}, logger?: Writable, appOpts: Omit<AppOptions, 'logger'> = {}): Promise<Harness> {
  const issuer = await new MockIssuer().start();
  const righq = await new MockRigHq().start();
  const config: Config = {
    issuer: issuer.url,
    clientId: 'rig-ui',
    publicUrl: 'http://placeholder',
    scopes: 'openid profile offline_access rig.read',
    righqUrl: righq.url,
    allowInsecure: true,
    port: 0,
    staticDir: makeStaticDir(),
    cookieSecure: false,
    appVersion: 'test',
    sessionIdleTtlSeconds: 2592000,
    loginFlowMax: 1000,
    ...over,
  };
  const app = await buildApp(config, { logger: logger ?? false, ...appOpts });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  // The redirect URI only needs to be consistent with the callback URL the BFF reconstructs.
  config.publicUrl = base;
  return {
    app,
    base,
    issuer,
    righq,
    config,
    async close() {
      await app.close();
      await issuer.stop();
      await righq.stop();
    },
  };
}

/** A minimal cookie-keeping client that never follows redirects. */
export class Client {
  cookies = new Map<string, string>();
  private h: Harness;
  constructor(h: Harness) {
    this.h = h;
  }

  private absorb(res: Response) {
    for (const sc of res.headers.getSetCookie()) {
      const [pair] = sc.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      if (value === '' || /max-age=0|expires=thu, 01 jan 1970/i.test(sc)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.cookies.size) {
      headers.set('cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    }
    const res = await fetch(`${this.h.base}${path}`, { ...init, headers, redirect: 'manual' });
    this.absorb(res);
    return res;
  }

  /** Full sign-in; returns the final redirect location. */
  async login(returnTo?: string): Promise<string | null> {
    const start = await this.fetch(`/auth/login${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`);
    const { code, state } = this.h.issuer.issueCode(start.headers.get('location')!);
    const cb = await this.fetch(`/auth/callback?code=${code}&state=${state}`);
    return cb.headers.get('location');
  }
}
