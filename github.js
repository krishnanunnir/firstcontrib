// Talks to GitHub's public REST API straight from the browser: no token, no server.
// Each visitor uses their own unauthenticated allowance (60 requests an hour, 10 searches a minute).

const API = 'https://api.github.com';
const BEGINNER_LABELS = ['good first issue', 'good-first-issue', 'beginner friendly', 'beginner-friendly', 'first-timers-only', 'first timers only'];
const USERNAME = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

export class SearchError extends Error {
  constructor(title, message) {
    super(message);
    this.title = title;
  }
}

async function get(path, signal) {
  const res = await fetch(API + path, { headers: { accept: 'application/vnd.github+json' }, signal });
  if (res.ok) return res.json();
  if (res.status === 403 || res.status === 429) {
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    const when = reset ? ` after ${new Date(reset * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ' in a few minutes';
    throw new SearchError('Too many searches for now', `GitHub limits how often one network can search. Try again${when}.`);
  }
  if (res.status === 404) return null;
  throw new Error(`GitHub responded ${res.status}`);
}

// Starred repos change rarely, so switching filters reuses them for the life of the page.
const starredCache = new Map();

async function starredRepos(username, signal) {
  const key = username.toLowerCase();
  if (!starredCache.has(key)) {
    const repos = await get(`/users/${encodeURIComponent(username)}/starred?per_page=100`, signal);
    if (!repos) throw new SearchError('User not found', `There's no GitHub user called “${username}”.`);
    starredCache.set(key, repos);
  }
  return starredCache.get(key);
}

export async function findIssues({ username, days, beginnerOnly, signal }) {
  if (!USERNAME.test(username)) throw new SearchError('Check the username', 'That doesn’t look like a GitHub username.');
  const starred = await starredRepos(username, signal);
  const repos = starred.filter((repo) => !repo.archived).map((repo) => `repo:${repo.full_name}`);
  if (repos.length === 0) return { starred: starred.length, total: 0, issues: [] };

  const since = new Date(Date.now() - days * 86_400_000).toISOString().replace(/\.\d+Z$/, 'Z');
  const labels = beginnerOnly ? ` label:${BEGINNER_LABELS.map((l) => `"${l}"`).join(',')}` : ''; // commas mean "any of"
  const q = `is:issue is:open created:>=${since}${labels} ${repos.join(' ')}`;
  const result = await get(`/search/issues?per_page=100&sort=created&order=desc&q=${encodeURIComponent(q)}`, signal);
  return { starred: starred.length, total: result.total_count, issues: toIssues(result.items) };
}

export function toIssues(items) {
  return items.map((item) => ({
    repo: item.repository_url.split('/repos/')[1],
    title: item.title,
    url: item.html_url,
    createdAt: item.created_at,
    comments: item.comments,
    excerpt: excerpt(item.body ?? ''),
    labels: item.labels.map(({ name, color }) => ({ name, color })),
    beginner: item.labels.some((l) => BEGINNER_LABELS.includes(l.name.toLowerCase())),
  }));
}

// Issue bodies are Markdown; strip the syntax that would read as noise in a two-line preview.
function excerpt(markdown, max = 240) {
  const text = markdown
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/^\s*(?:#{1,6}|[-*+]\s+\[[ x]\]|[-*+]|\d+\.|>)\s*/gim, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}
