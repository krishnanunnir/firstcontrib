import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { findIssues, RANGES } from './src/github.js';

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.error('GITHUB_TOKEN is not set. Copy .env.example to .env and add a token.');
  process.exit(1);
}

const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' };
// A fixed list of files read once at startup, so request paths never touch the file system.
const ASSETS = Object.fromEntries(
  await Promise.all(
    ['index.html', 'style.css', 'app.js', 'favicon.svg'].map(async (f) => [f, await readFile(new URL(`public/${f}`, import.meta.url))]),
  ),
);
const USERNAME = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

const send = (res, status, body, type) => res.writeHead(status, { 'content-type': type }).end(body);
const json = (res, status, data) => send(res, status, JSON.stringify(data), 'application/json');

async function api(url, res) {
  const username = url.searchParams.get('username')?.trim() ?? '';
  const days = Number(url.searchParams.get('days'));
  if (!USERNAME.test(username)) return json(res, 400, { error: 'That doesn’t look like a GitHub username.' });
  if (!RANGES[days]) return json(res, 400, { error: 'Pick a time range.' });
  try {
    json(res, 200, await findIssues({ username, days, beginnerOnly: url.searchParams.get('beginner') === '1', token }));
  } catch (err) {
    if (!err.expose) console.error(err);
    json(res, err.status ?? 502, { error: err.expose ? err.message : 'We couldn’t reach GitHub. Try again in a moment.' });
  }
}

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/issues') return api(url, res);
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (Object.hasOwn(ASSETS, file)) return send(res, 200, ASSETS[file], TYPES[file.split('.').pop()]);
  send(res, 404, 'Not found', 'text/plain');
});

const port = process.env.PORT ?? 3000;
server.listen(port, () => console.log(`firstcontrib running at http://localhost:${port}`));
