import { test } from 'node:test';
import assert from 'node:assert/strict';
import { main, parseArgs, resolveToken, formatText, UsageError } from '../cli.js';

// Fake credentials only. Every test checks that these strings never reach the output.
const SECRET = 'ghp_cli_fake_secret_do_not_print';

const issue = (title, labels = [], body = '') => ({
  title,
  html_url: 'https://github.com/a/one/issues/1',
  repository_url: 'https://api.github.com/repos/a/one',
  created_at: '2026-03-02T00:00:00Z',
  comments: 2,
  body,
  labels: labels.map((name) => ({ id: 1, name, color: '7057ff' })),
});

function capture() {
  const chunks = [];
  return { write(chunk) { chunks.push(String(chunk)); return true; }, text: () => chunks.join('') };
}

// Run the CLI against a fake fetch, always restoring the real one afterwards.
async function runCli(argv, { env = {}, routes }) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return routes(String(url), init, calls.length);
  };
  const stdout = capture();
  const stderr = capture();
  try {
    const code = await main(argv, { env, stdout, stderr });
    return { code, stdout: stdout.text(), stderr: stderr.text(), calls };
  } finally {
    globalThis.fetch = original;
  }
}

test('parseArgs accepts the username, filters, output mode and token in any order', () => {
  assert.deepEqual(parseArgs(['octocat', '--days', '30', '--beginner', '--json', '-t', SECRET]), {
    username: 'octocat', days: 30, beginnerOnly: true, json: true, token: SECRET, help: false, version: false,
  });
  assert.equal(parseArgs(['octocat']).days, 7);
  const equals = parseArgs(['--days=1', `--token=${SECRET}`, '--beginner', '--', 'octocat']);
  assert.equal(equals.username, 'octocat');
  assert.equal(equals.days, 1);
  assert.equal(equals.token, SECRET);
});

test('parseArgs rejects invalid values with helpful errors', () => {
  assert.throws(() => parseArgs(['octocat', '--days', '0']), (e) => e instanceof UsageError && /between 1 and 36500/.test(e.message));
  assert.throws(() => parseArgs(['octocat', '--days', 'soon']), UsageError);
  assert.throws(() => parseArgs(['octocat', '--days']), /needs a value/);
  assert.throws(() => parseArgs(['octocat', '--wibble']), /Unknown option: --wibble/);
  assert.throws(() => parseArgs(['octocat', 'hubot']), /one GitHub username/);
  assert.throws(() => parseArgs(['octocat', '--json=yes']), /does not take a value/);
  assert.throws(() => parseArgs(['octocat', '--token', '   ']), /non-empty token/);
});

test('resolveToken prefers --token, then GITHUB_TOKEN, then GH_TOKEN', () => {
  const env = { GITHUB_TOKEN: 'env-token', GH_TOKEN: 'gh-token' };
  assert.equal(resolveToken({ token: 'cli-token', env }), 'cli-token');
  assert.equal(resolveToken({ env }), 'env-token');
  assert.equal(resolveToken({ env: { GH_TOKEN: 'gh-token' } }), 'gh-token');
  assert.equal(resolveToken({ env: { GITHUB_TOKEN: '  ' } }), undefined);
  assert.equal(resolveToken({ env: {} }), undefined);
});

test('text output keeps the site query semantics and never prints the token', async () => {
  const { code, stdout, stderr, calls } = await runCli(['cli-text-user', '--days', '30', '--beginner'], {
    env: { GITHUB_TOKEN: SECRET },
    routes: (url) => new Response(JSON.stringify(url.includes('/starred')
      ? [{ full_name: 'a/one', archived: false }, { full_name: 'b/archived', archived: true }]
      : { total_count: 5, items: [issue('Fix the first bug', ['Good First Issue', 'help wanted'], '<!-- note -->\n## Steps\n- [ ] **Click** [here](https://x.y)')] })),
  });
  assert.equal(code, 0);
  assert.equal(stderr, '');
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.init.headers.authorization, `Bearer ${SECRET}`);
    assert.ok(!call.url.includes(SECRET));
  }
  assert.match(calls[0].url, /\/users\/cli-text-user\/starred\?per_page=100$/);
  const search = new URL(calls[1].url);
  assert.equal(search.pathname, '/search/issues');
  assert.equal(search.searchParams.get('per_page'), '100');
  assert.equal(search.searchParams.get('sort'), 'created');
  assert.equal(search.searchParams.get('order'), 'desc');
  const q = search.searchParams.get('q');
  assert.match(q, /^is:issue is:open created:>=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ label:"good first issue",/);
  assert.match(q, /repo:a\/one$/);
  assert.ok(!q.includes('b/archived'));
  assert.match(stdout, /Showing the newest 1 of 5 open issues created in the last 30 days across 2 starred repositories\./);
  assert.match(stdout, /1\. a\/one — Fix the first bug\n   https:\/\/github\.com\/a\/one\/issues\/1\n   beginner-friendly · 2 comments · opened 2026-03-02/);
  assert.match(stdout, /Labels: Good First Issue, help wanted/);
  assert.match(stdout, /Steps Click here/);
  assert.ok(!stdout.includes(SECRET) && !stderr.includes(SECRET));
});

test('--json emits only JSON with metadata and results', async () => {
  const { code, stdout, stderr, calls } = await runCli(['cli-json-user', '--json'], {
    env: { GH_TOKEN: SECRET },
    routes: (url) => new Response(JSON.stringify(url.includes('/starred')
      ? [{ full_name: 'a/one', archived: false }]
      : { total_count: 1, items: [issue('Only issue')] })),
  });
  assert.equal(code, 0);
  assert.equal(stderr, '');
  const data = JSON.parse(stdout);
  assert.deepEqual(Object.keys(data).sort(), ['beginnerOnly', 'days', 'issues', 'returned', 'starred', 'total', 'username']);
  assert.equal(data.username, 'cli-json-user');
  assert.equal(data.days, 7);
  assert.equal(data.beginnerOnly, false);
  assert.equal(data.starred, 1);
  assert.equal(data.total, 1);
  assert.equal(data.returned, 1);
  assert.equal(data.issues[0].title, 'Only issue');
  assert.equal(data.issues[0].beginner, false);
  assert.doesNotMatch(new URL(calls[1].url).searchParams.get('q'), /label:/);
  assert.ok(!stdout.includes(SECRET));
});

test('the CLI needs no token for help or version and never calls GitHub for them', async () => {
  const help = await runCli(['--help'], { routes: () => { throw new Error('fetch should not be called'); } });
  assert.equal(help.code, 0);
  assert.equal(help.stderr, '');
  assert.equal(help.calls.length, 0);
  assert.match(help.stdout, /Usage: firstcontrib <username> \[options\]/);
  assert.match(help.stdout, /GITHUB_TOKEN, GH_TOKEN/);
  const version = await runCli(['--version'], { routes: () => { throw new Error('fetch should not be called'); } });
  assert.equal(version.code, 0);
  assert.equal(version.stderr, '');
  assert.match(version.stdout, /^\d+\.\d+\.\d+\n$/);
});

test('a missing token exits 2 with instructions and makes no request', async () => {
  const { code, stdout, stderr, calls } = await runCli(['cli-no-token'], { routes: () => { throw new Error('fetch should not be called'); } });
  assert.equal(code, 2);
  assert.equal(stdout, '');
  assert.equal(calls.length, 0);
  assert.match(stderr, /No GitHub token found/);
  assert.match(stderr, /GITHUB_TOKEN/);
  assert.match(stderr, /--token <pat>/);
  assert.match(stderr, /firstcontrib --help/);
});

test('usage errors exit 2 without contacting GitHub', async () => {
  const env = { GITHUB_TOKEN: SECRET };
  const noUser = await runCli(['--json'], { env, routes: () => { throw new Error('fetch should not be called'); } });
  assert.equal(noUser.code, 2);
  assert.equal(noUser.stdout, '');
  assert.equal(noUser.calls.length, 0);
  assert.match(noUser.stderr, /Missing a GitHub username/);
  const badDays = await runCli(['octocat', '--days', '0'], { env, routes: () => { throw new Error('fetch should not be called'); } });
  assert.equal(badDays.code, 2);
  assert.match(badDays.stderr, /--days must be/);
  const badName = await runCli(['bad..name'], { env, routes: () => { throw new Error('fetch should not be called'); } });
  assert.equal(badName.code, 2);
  assert.match(badName.stderr, /GitHub username/);
});

test('GitHub and network failures exit 1 with actionable, redacted messages', async (t) => {
  const cases = [
    {
      name: '401 unauthorized',
      routes: () => new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 }),
      expected: [/GitHub rejected the token/, /401 Unauthorized/, /GITHUB_TOKEN or --token/],
    },
    {
      name: '403 rate limit',
      routes: () => new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '4102444800' } }),
      expected: [/Rate limit reached/, /Try again after/, /api\.github\.com\/rate_limit/],
    },
    {
      name: '403 forbidden without an exhausted allowance',
      routes: () => new Response(JSON.stringify({ message: `Resource not accessible by integration (${SECRET})` }), { status: 403 }),
      expected: [/GitHub refused the request/, /403 Forbidden: Resource not accessible/, /SAML SSO/, /\[redacted\]/],
    },
    {
      name: '429 secondary limit',
      routes: () => new Response('{}', { status: 429, headers: { 'retry-after': '120' } }),
      expected: [/Rate limit reached/, /Try again in 120 seconds/],
    },
    {
      name: '404 unknown user',
      routes: () => new Response('{}', { status: 404 }),
      expected: [/User not found/, /no GitHub user called/],
    },
    {
      name: 'network failure',
      routes: () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND api.github.com'), { code: 'ENOTFOUND' }) }); },
      expected: [/Couldn't reach GitHub/, /network connection/, /ENOTFOUND/],
    },
  ];
  for (const [i, c] of cases.entries()) {
    await t.test(c.name, async () => {
      const { code, stdout, stderr } = await runCli([`cli-error-user-${i}`, '--token', SECRET], { routes: c.routes });
      assert.equal(code, 1);
      assert.equal(stdout, '');
      for (const re of c.expected) assert.match(stderr, re);
      assert.ok(!stderr.includes(SECRET), 'the token must not be echoed in error output');
    });
  }
});

test('formatText handles no stars, no matches and singular counts', () => {
  const args = { username: 'octocat', days: 1, beginnerOnly: true };
  assert.match(formatText(args, { starred: 0, total: 0, issues: [] }), /hasn't starred any repositories yet/);
  const none = formatText(args, { starred: 2, total: 0, issues: [] });
  assert.match(none, /No open issues found in the last 1 day across 2 starred repositories\./);
  assert.match(none, /without --beginner/);
  const one = { repo: 'a/one', title: 'One', url: 'https://x', createdAt: '2026-03-02T00:00:00Z', comments: 1, excerpt: '', labels: [], beginner: false };
  const text = formatText(args, { starred: 1, total: 1, issues: [one] });
  assert.match(text, /^1 open issue created in the last 1 day across 1 starred repository\./);
  assert.match(text, /1 comment · opened 2026-03-02/);
  assert.doesNotMatch(text, /Labels:|beginner-friendly/);
});
