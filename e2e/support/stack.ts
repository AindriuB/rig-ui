// Starts and stops the whole stack: mock issuer, mock rig-hq, and the real BFF.
// Every port is ephemeral and every path is inside the worktree, so two runs can overlap.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOCK_CLIENT_ID, startMockIssuer, type MockIssuer } from './mock-issuer';
import { startMockRigHq, type MockRigHq } from './mock-righq';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

let issuer: MockIssuer | undefined;
let hq: MockRigHq | undefined;
let bff: ChildProcess | undefined;

/** The BFF needs its own public URL (for the OIDC redirect) before it listens. */
function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolvePort(port));
    });
  });
}

export function assertBuilt(): void {
  const missing = ['dist/index.html', 'server/dist/index.js'].filter(
    (p) => !existsSync(resolve(root, p)),
  );
  if (missing.length) {
    throw new Error(
      `e2e needs the built app; missing ${missing.join(' and ')}. ` +
        'Run `npm run build && npm --prefix server ci && npm --prefix server run build` first.',
    );
  }
}

async function waitHealthy(url: string, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`the BFF exited with code ${child.exitCode}`);
    try {
      if ((await fetch(`${url}/healthz`)).ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the BFF did not become healthy within 20s');
}

export async function startStack(): Promise<void> {
  assertBuilt();
  try {
    issuer = await startMockIssuer();
    hq = await startMockRigHq();
    const port = await freePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    bff = spawn(process.execPath, [resolve(root, 'server/dist/index.js')], {
      cwd: root,
      stdio: 'ignore',
      env: {
        PATH: process.env.PATH,
        OIDC_ISSUER: issuer.url,
        OIDC_CLIENT_ID: MOCK_CLIENT_ID,
        OIDC_ALLOW_INSECURE: 'true',
        PUBLIC_URL: baseUrl,
        RIGHQ_URL: hq.url,
        PORT: String(port),
        STATIC_DIR: resolve(root, 'dist'),
        COOKIE_SECURE: 'false',
        APP_VERSION: '0.0.0-e2e',
      },
    });
    await waitHealthy(baseUrl, bff);
    process.env.E2E_BASE_URL = baseUrl;
    process.env.E2E_HQ_URL = hq.url;
    process.env.E2E_ISSUER_URL = issuer.url;
  } catch (err) {
    await stopStack();
    throw err;
  }
}

export async function stopStack(): Promise<void> {
  const child = bff;
  bff = undefined;
  if (child && child.exitCode === null) {
    const exited = new Promise<void>((r) => child.once('exit', () => r()));
    child.kill('SIGTERM');
    await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
  await hq?.close();
  await issuer?.close();
  hq = issuer = undefined;
}
