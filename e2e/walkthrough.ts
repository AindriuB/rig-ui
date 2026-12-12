import { isIPv4 } from 'node:net';
import { createInterface } from 'node:readline';
import { preview } from 'vite';
import { rolloutData } from './support/rollout-data';

const host = process.argv[2] ?? '127.0.0.1';
if (!isIPv4(host) || !/^(127\.0\.0\.1$|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host))
  throw Error('Use loopback or a private LAN IPv4 address');
let start = Date.now();
let resolved = false;
const server = await preview({
  // Do not load the development proxy to the real backend.
  configFile: false,
  envDir: false,
  preview: { host, port: 4178, strictPort: true, cors: false },
  plugins: [
    {
      name: 'walkthrough',
      configurePreviewServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = new URL(req.url ?? '/', 'http://localhost');
          const path = url.pathname;
          res.setHeader('Cache-Control', 'no-store');
          if (req.method !== 'GET') {
            res.statusCode = 405;
            return res.end();
          }
          if (
            path === '/overview' ||
            path.startsWith('/assets/') ||
            path === '/theme-boot.js' ||
            path === '/favicon.svg'
          )
            return next();
          if (path === '/reports/checkout.txt') {
            res.setHeader('Content-Type', 'text/plain');
            return res.end('Practice checkout tests\nRevision ' + 'a'.repeat(40) + '\nPassed\n');
          }
          if (path.startsWith('/api/')) {
            const result = rolloutData(start, resolved).read(url);
            res.setHeader('Content-Type', 'application/json');
            if (!result) res.statusCode = 404;
            return res.end(JSON.stringify(result ?? {}));
          }
          res.setHeader('Content-Type', 'text/html');
          res.end(
            'This practice session covers Overview only. <a href="/overview?team=pilot">Restart Overview</a>',
          );
        });
      },
    },
  ],
});
const base = 'http://' + host + ':4178/overview';
console.log('Practice only. Start at ' + base + '?team=pilot');
console.log(
  'Later cases\n' +
    base +
    '?repo=org/empty\n' +
    base +
    '?team=pilot\n' +
    base +
    '?repo=org/archive',
);
console.log('Enter resolve or reset. Ctrl+C stops the session.');
const terminal = createInterface({ input: process.stdin });
terminal.on('line', (line) => {
  if (line.trim() === 'resolve') resolved = true;
  else if (line.trim() === 'reset') {
    start = Date.now();
    resolved = false;
  } else return console.log('Enter resolve or reset.');
  console.log(resolved ? 'Resolved. Wait for refresh.' : 'Reset. Reopen the start URL.');
});
terminal.on('close', () => server.close());
