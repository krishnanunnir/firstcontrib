import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findIssues, toIssues, SearchError } from '../github.js';

const item = (title, labels = [], body = '') => ({
  title,
  html_url: `https://github.com/a/one/issues/${title}`,
  repository_url: 'https://api.github.com/repos/a/one',
  created_at: '2026-03-02T00:00:00Z',
  comments: 2,
  body,
  labels: labels.map((name) => ({ id: 1, name, color: '7057ff' })),
});

test('maps search results and cleans Markdown out of the excerpt', () => {
  const [issue] = toIssues([item('t', ['Good First Issue'], '<!-- tmpl -->\n## Steps\n- [ ] **Click** [here](https://x.y) `now`\n![img](a.png)')]);
  assert.equal(issue.repo, 'a/one');
  assert.equal(issue.beginner, true);
  assert.equal(issue.comments, 2);
  assert.deepEqual(issue.labels, [{ name: 'Good First Issue', color: '7057ff' }]);
  assert.equal(issue.excerpt, 'Steps Click here now');
});

test('searches all unarchived starred repos at once and reuses the starred list', async (t) => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    const body = url.includes('/starred')
      ? [{ full_name: 'a/one', archived: false }, { full_name: 'b/old', archived: true }]
      : { total_count: 1, items: [item('t')] };
    return new Response(JSON.stringify(body));
  });
  const first = await findIssues({ username: 'Cache-Test', days: 7, beginnerOnly: true });
  await findIssues({ username: 'cache-test', days: 30, beginnerOnly: false });

  assert.deepEqual(first, { starred: 2, total: 1, issues: toIssues([item('t')]) });
  assert.equal(urls.filter((u) => u.includes('/starred')).length, 1);
  const q = new URL(urls[1]).searchParams.get('q');
  assert.match(q, /is:issue is:open created:>=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ label:"good first issue",/);
  assert.match(q, /repo:a\/one$/);
});

test('unknown users and bad usernames give readable errors', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 404 }));
  await assert.rejects(findIssues({ username: 'nobody-here', days: 7 }), (e) => e instanceof SearchError && /no GitHub user/.test(e.message));
  await assert.rejects(findIssues({ username: 'bad..name', days: 7 }), SearchError);
});

test('anonymous requests keep the browser-safe headers and tokens travel only in Authorization', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    seen.push({ url, headers: init.headers });
    const body = url.includes('/starred') ? [{ full_name: 'a/one', archived: false }] : { total_count: 0, items: [] };
    return new Response(JSON.stringify(body));
  });
  await findIssues({ username: 'Header-Anon-Test', days: 7 });
  await findIssues({ username: 'Header-Auth-Test', days: 7, token: 'ghp_fake_header_token' });
  assert.deepEqual(seen[0].headers, { accept: 'application/vnd.github+json' });
  assert.equal(seen[2].headers.authorization, 'Bearer ghp_fake_header_token');
  assert.equal(seen[2].headers['x-github-api-version'], '2022-11-28');
  assert.ok(seen.slice(2).every(({ url, headers }) => !url.includes(headers.authorization.slice(7)) && headers.authorization === 'Bearer ghp_fake_header_token'));
});
