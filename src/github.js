// Days of history → how many recent open issues to fetch per starred repo.
export const RANGES = { 1: 50, 7: 30, 30: 30, 365: 30 };

const BEGINNER_LABELS = new Set([
  'good first issue',
  'good-first-issue',
  'beginner friendly',
  'beginner-friendly',
  'first-timers-only',
  'first timers only',
]);

const STARRED_QUERY = `
query ($login: String!) {
  user(login: $login) {
    starredRepositories(first: 100, orderBy: {field: STARRED_AT, direction: DESC}) {
      nodes { name owner { login } isArchived }
    }
  }
}`;

const ISSUE_FIELDS = `
  nameWithOwner
  issues(first: $perRepo, filterBy: {states: OPEN, since: $since}, orderBy: {field: CREATED_AT, direction: DESC}) {
    nodes {
      title
      url
      createdAt
      bodyText
      comments { totalCount }
      labels(first: 10) { nodes { name color } }
    }
  }`;

// GitHub's GraphQL resource limits reject ~50 repos × 30 issues in one query; 10 repos per query, in parallel, measured fastest (~2s).
const CHUNK = 10;

// The starred list costs ~2.5s and rarely changes, so changing filters reuses it for a while.
// shortcut: in-memory and per process, cleared at 1000 users; move to a shared cache if this runs on several instances.
const STARRED_TTL = 10 * 60_000;
const starredCache = new Map();

const clientError = (status, message) => Object.assign(new Error(message), { status, expose: true });
const rateLimited = () => clientError(429, 'GitHub is rate limiting us. Try again in a few minutes.');

async function graphql(token, query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'user-agent': 'firstcontrib' },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 403 || res.status === 429) throw rateLimited();
  if (!res.ok) throw new Error(`GitHub responded ${res.status}`);
  const body = await res.json();
  if (body.errors?.some((e) => e.type === 'RATE_LIMITED')) throw rateLimited();
  return body;
}

async function starredRepos(token, username) {
  const key = username.toLowerCase();
  const hit = starredCache.get(key);
  if (hit && Date.now() - hit.at < STARRED_TTL) return hit.repos;

  const { data, errors } = await graphql(token, STARRED_QUERY, { login: username });
  if (errors?.some((e) => e.type === 'NOT_FOUND')) throw clientError(404, `There's no GitHub user called “${username}”.`);
  if (!data?.user) throw new Error(`GitHub GraphQL error: ${JSON.stringify(errors)}`);
  const repos = data.user.starredRepositories.nodes;
  if (starredCache.size >= 1000) starredCache.clear();
  starredCache.set(key, { at: Date.now(), repos });
  return repos;
}

export async function findIssues({ username, days, beginnerOnly, token }) {
  const since = new Date(Date.now() - days * 86_400_000);
  const allStarred = await starredRepos(token, username);
  const starred = allStarred.filter((repo) => !repo.isArchived);
  const chunks = [];
  for (let i = 0; i < starred.length; i += CHUNK) chunks.push(starred.slice(i, i + CHUNK));
  const pages = await Promise.all(
    chunks.map((repos) => {
      const fields = repos.map((r, i) => `r${i}: repository(owner: ${JSON.stringify(r.owner.login)}, name: ${JSON.stringify(r.name)}) {${ISSUE_FIELDS}}`);
      return graphql(token, `query ($since: DateTime!, $perRepo: Int!) {\n${fields.join('\n')}\n}`, { since, perRepo: RANGES[days] });
    }),
  );
  // Partial errors (a repo that went private, a resource limit) leave nulls; keep whatever did come back.
  const repos = pages.flatMap((page) => Object.values(page.data ?? {}));
  return { starred: allStarred.length, issues: toIssues(repos, since, beginnerOnly) };
}

// `since` in the issues query matches issues *updated* since then; keep only the ones *opened* since then.
export function toIssues(repos, since, beginnerOnly) {
  return repos
    .filter(Boolean)
    .flatMap((repo) =>
      (repo.issues?.nodes ?? []).filter(Boolean).map((issue) => ({
        repo: repo.nameWithOwner,
        title: issue.title,
        url: issue.url,
        createdAt: issue.createdAt,
        comments: issue.comments.totalCount,
        excerpt: excerpt(issue.bodyText),
        labels: issue.labels.nodes,
        beginner: issue.labels.nodes.some((l) => BEGINNER_LABELS.has(l.name.toLowerCase())),
      })),
    )
    .filter((issue) => new Date(issue.createdAt) > since && (!beginnerOnly || issue.beginner))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function excerpt(text, max = 240) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max).trimEnd()}…` : flat;
}
