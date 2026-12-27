// Talks to GitHub's REST API. The browser uses it without a token; the CLI passes a personal access token.
// Unauthenticated calls use the visitor's allowance (60 requests an hour, 10 searches a minute).

const API = 'https://api.github.com';
const BEGINNER_LABELS = ['good first issue', 'good-first-issue', 'beginner friendly', 'beginner-friendly', 'first-timers-only', 'first timers only'];
const USERNAME = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const HEADERS = { accept: 'application/vnd.github+json' };
const CLI_HEADERS = { ...HEADERS, 'x-github-api-version': '2022-11-28', 'user-agent': 'firstcontrib' };

export class SearchError extends Error {
  constructor(title, message, hint) {
    super(message);
    this.title = title;
    this.hint = hint;
  }
}

export function isValidUsername(username) {
  return USERNAME.test(username);
}

function rateLimitWait(res) {
  const retryAfter = Number(res.headers.get('retry-after'));
  if (retryAfter > 0) return `in ${Math.ceil(retryAfter)} seconds`;
  const reset = Number(res.headers.get('x-ratelimit-reset'));
  return reset ? `after ${new Date(reset * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'in a few minutes';
}

async function get(path, { token, signal } = {}) {
  const headers = token ? { ...CLI_HEADERS, authorization: `Bearer ${token}` } : HEADERS;
  let res;
  try {
    res = await fetch(API + path, { headers, signal });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    const cause = error?.cause?.code || error?.cause?.message;
    throw new SearchError("Couldn't reach GitHub", `Check your network connection and try again${cause ? ` (${cause})` : ''}.`);
  }
  if (res.ok) return res.json();
  if (res.status === 401) {
    throw new SearchError('GitHub rejected the token', 'GitHub returned 401 Unauthorized.', 'Check that GITHUB_TOKEN or --token holds a valid, unexpired personal access token.');
  }
  if (res.status === 403 || res.status === 429) {
    let detail = '';
    try { detail = (await res.json()).message ?? ''; } catch { /* not JSON */ }
    // 403 is only a rate limit when the allowance is gone or GitHub says so; otherwise it is a permissions problem.
    if (res.status === 429 || res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(detail)) {
      throw new SearchError(
        'Rate limit reached',
        `GitHub's API allowance for this network or token is used up. Try again ${rateLimitWait(res)}.`,
        'Check your remaining allowance at https://api.github.com/rate_limit, or wait and try again.',
      );
    }
    throw new SearchError(
      'GitHub refused the request',
      `GitHub returned 403 Forbidden${detail ? `: ${detail}` : '.'}`,
      'Check that your token can read public repositories. If your organization uses SAML SSO, authorize the token for it; otherwise try again later.',
    );
  }
  if (res.status === 404) return null;
  throw new SearchError(`GitHub responded ${res.status}`, `GitHub returned ${res.status}${res.statusText ? ` ${res.statusText}` : ''}.`);
}

// Starred repos change rarely, so switching filters reuses them for the life of the page.
const starredCache = new Map();

async function starredRepos(username, { token, signal } = {}) {
  const key = username.toLowerCase();
  if (!starredCache.has(key)) {
    const repos = await get(`/users/${encodeURIComponent(username)}/starred?per_page=100`, { token, signal });
    if (!repos) throw new SearchError('User not found', `There's no GitHub user called “${username}”.`);
    starredCache.set(key, repos);
  }
  return starredCache.get(key);
}

export async function findIssues({ username, days, beginnerOnly, token, signal }) {
  if (!isValidUsername(username)) throw new SearchError('Check the username', 'That doesn’t look like a GitHub username.');
  const starred = await starredRepos(username, { token, signal });
  const repos = starred.filter((repo) => !repo.archived).map((repo) => `repo:${repo.full_name}`);
  if (repos.length === 0) return { starred: starred.length, total: 0, issues: [] };

  const since = new Date(Date.now() - days * 86_400_000).toISOString().replace(/\.\d+Z$/, 'Z');
  const labels = beginnerOnly ? ` label:${BEGINNER_LABELS.map((l) => `"${l}"`).join(',')}` : ''; // commas mean "any of"
  const q = `is:issue is:open created:>=${since}${labels} ${repos.join(' ')}`;
  const result = await get(`/search/issues?per_page=100&sort=created&order=desc&q=${encodeURIComponent(q)}`, { token, signal });
  if (!result) throw new SearchError('Search unavailable', 'GitHub could not run this search right now (404). Try again later.');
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
