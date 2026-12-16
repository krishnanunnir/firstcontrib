import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findIssues, toIssues } from '../src/github.js';

const issue = (title, createdAt, labels = []) => ({
  title,
  url: `https://github.com/x/${title}`,
  createdAt,
  bodyText: '  Some\n\n  body  ',
  comments: { totalCount: 2 },
  labels: { nodes: labels.map((name) => ({ name, color: '7057ff' })) },
});

const repos = [
  { nameWithOwner: 'a/one', issues: { nodes: [issue('old', '2026-01-01T00:00:00Z'), issue('new', '2026-03-02T00:00:00Z', ['Good First Issue'])] } },
  { nameWithOwner: 'b/two', issues: { nodes: [issue('mid', '2026-03-01T00:00:00Z', ['bug'])] } },
  null, // a repo GitHub could not return
  { nameWithOwner: 'c/partial', issues: { nodes: [null] } }, // an issue cut off by a resource limit
];
const since = new Date('2026-02-01T00:00:00Z');

test('keeps issues opened since the cutoff, newest first, skipping nulls from partial responses', () => {
  const issues = toIssues(repos, since, false);
  assert.deepEqual(issues.map((i) => i.title), ['new', 'mid']);
  assert.equal(issues[0].repo, 'a/one');
  assert.equal(issues[0].excerpt, 'Some body');
  assert.equal(issues[0].comments, 2);
});

test('beginner filter matches labels case-insensitively', () => {
  const issues = toIssues(repos, since, true);
  assert.deepEqual(issues.map((i) => i.title), ['new']);
  assert.equal(issues[0].beginner, true);
});

test('reuses the starred list across searches and splits repos into chunks of 10', async (t) => {
  const starred = Array.from({ length: 23 }, (_, i) => ({ name: `r${i}`, owner: { login: 'o' }, isArchived: false }));
  const bodies = [];
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    const { query } = JSON.parse(body);
    bodies.push(query);
    const data = query.includes('starredRepositories')
      ? { user: { starredRepositories: { nodes: starred } } }
      : Object.fromEntries((query.match(/r\d+: repository/g) ?? []).map((_, i) => [`r${i}`, { nameWithOwner: 'o/x', issues: { nodes: [] } }]));
    return new Response(JSON.stringify({ data }));
  });
  const args = { username: 'Cache-Test', days: 7, beginnerOnly: false, token: 't' };
  assert.equal((await findIssues(args)).starred, 23);
  await findIssues({ ...args, username: 'cache-test', days: 30 });
  assert.equal(bodies.filter((q) => q.includes('starredRepositories')).length, 1);
  assert.equal(bodies.filter((q) => q.includes('repository(')).length, 6); // 3 chunks per search
});
