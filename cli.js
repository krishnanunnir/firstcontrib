import { readFileSync } from 'node:fs';
import { findIssues, SearchError, isValidUsername } from './github.js';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export class UsageError extends Error {}

const HELP = `Usage: firstcontrib <username> [options]

Find the newest open issues in the repositories a GitHub user has starred.

Options:
  -d, --days <n>      Only include issues created in the last n days (default: 7)
  -b, --beginner      Only include beginner-friendly issues
      --json          Print results as JSON
  -t, --token <pat>   GitHub personal access token (prefer GITHUB_TOKEN or GH_TOKEN)
  -h, --help          Show this help
      --version       Show the version

Environment:
  GITHUB_TOKEN, GH_TOKEN   Personal access token; --token takes precedence.
                           --token can be visible in shell history and process lists.

Exit codes: 0 success, 1 GitHub or network error, 2 invalid usage

Examples:
  GITHUB_TOKEN=ghp_... firstcontrib octocat --days 30 --beginner
  firstcontrib octocat --json | jq .issues
`;

export function parseArgs(argv) {
  const args = { username: '', days: 7, beginnerOnly: false, json: false, token: undefined, help: false, version: false };
  const names = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      names.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith('-') || arg === '-') {
      names.push(arg);
      continue;
    }
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const name = eq === -1 ? arg : arg.slice(0, eq);
    let value = eq === -1 ? undefined : arg.slice(eq + 1);
    const flag = (on) => {
      if (value !== undefined) throw new UsageError(`${name} does not take a value.`);
      on();
    };
    const take = () => {
      if (value === undefined) {
        if (i + 1 >= argv.length || argv[i + 1].startsWith('-')) throw new UsageError(`${name} needs a value.`);
        value = argv[++i];
      }
      return value;
    };
    switch (name) {
      case '-h': case '--help': flag(() => { args.help = true; }); break;
      case '--version': flag(() => { args.version = true; }); break;
      case '-b': case '--beginner': flag(() => { args.beginnerOnly = true; }); break;
      case '--json': flag(() => { args.json = true; }); break;
      case '-d': case '--days': {
        const raw = take();
        const days = /^\d+$/.test(raw) ? Number(raw) : 0;
        if (days < 1 || days > 36500) throw new UsageError(`${name} must be a whole number of days between 1 and 36500 (got "${raw}").`);
        args.days = days;
        break;
      }
      case '-t': case '--token': {
        const raw = take().trim();
        if (!raw) throw new UsageError(`${name} needs a non-empty token.`);
        args.token = raw;
        break;
      }
      default: throw new UsageError(`Unknown option: ${arg}`);
    }
  }
  if (names.length > 1) throw new UsageError(`Expected one GitHub username, got ${names.length}.`);
  args.username = names[0] ?? '';
  return args;
}

// An explicit --token wins over the environment; GITHUB_TOKEN wins over GH_TOKEN.
export function resolveToken({ token, env = process.env } = {}) {
  for (const value of [token, env.GITHUB_TOKEN, env.GH_TOKEN]) {
    if (value?.trim()) return value.trim();
  }
  return undefined;
}

export function formatText({ username, days, beginnerOnly }, data) {
  const day = `${days} day${days === 1 ? '' : 's'}`;
  if (data.starred === 0) return `${username} hasn't starred any repositories yet. Star a few projects on GitHub, then try again.`;
  if (data.issues.length === 0) {
    const lines = [`No open issues found in the last ${day} across ${data.starred} starred repositories.`];
    if (beginnerOnly) lines.push('Try again without --beginner, or with a longer --days range.');
    return lines.join('\n');
  }
  const lines = [];
  const stars = `${data.starred} starred repositor${data.starred === 1 ? 'y' : 'ies'}`;
  const summary = `open issue${data.total === 1 ? '' : 's'} created in the last ${day} across ${stars}`;
  if (data.total > data.issues.length) lines.push(`Showing the newest ${data.issues.length} of ${data.total} ${summary}.`);
  else lines.push(`${data.total} ${summary}.`);
  for (const [i, issue] of data.issues.entries()) {
    const comments = `${issue.comments} comment${issue.comments === 1 ? '' : 's'}`;
    const meta = [issue.beginner && 'beginner-friendly', comments, `opened ${issue.createdAt.slice(0, 10)}`].filter(Boolean);
    lines.push('', `${i + 1}. ${issue.repo} — ${issue.title}`, `   ${issue.url}`, `   ${meta.join(' · ')}`);
    if (issue.labels.length) lines.push(`   Labels: ${issue.labels.map((label) => label.name).join(', ')}`);
    if (issue.excerpt) lines.push(`   ${issue.excerpt}`);
  }
  return lines.join('\n');
}

function describeError(error) {
  if (error instanceof UsageError) return [`firstcontrib: ${error.message}`, 'Run "firstcontrib --help" for usage.'];
  if (error instanceof SearchError) {
    return [`firstcontrib: ${error.title}`, error.message, error.hint && `Hint: ${error.hint}`].filter(Boolean);
  }
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
    return ['firstcontrib: Request cancelled or timed out.', 'Check your connection and try again.'];
  }
  return ['firstcontrib: Something went wrong.', error?.message || String(error)];
}

export async function main(argv, { env = process.env, stdout = process.stdout, stderr = process.stderr } = {}) {
  const out = (text) => stdout.write(text.endsWith('\n') ? text : `${text}\n`);
  const err = (text) => stderr.write(text.endsWith('\n') ? text : `${text}\n`);
  let token;
  try {
    const args = parseArgs(argv);
    if (args.help) { out(HELP); return 0; }
    if (args.version) { out(pkg.version); return 0; }
    if (!args.username) throw new UsageError('Missing a GitHub username.');
    token = resolveToken({ token: args.token, env });
    if (!token) {
      throw new UsageError('No GitHub token found. Set GITHUB_TOKEN (or GH_TOKEN) to a personal access token, or pass --token <pat>. Create one at https://github.com/settings/tokens.');
    }
    if (!isValidUsername(args.username)) throw new UsageError("That doesn't look like a GitHub username.");
    const data = await findIssues({ username: args.username, days: args.days, beginnerOnly: args.beginnerOnly, token });
    if (args.json) {
      out(JSON.stringify({ username: args.username, days: args.days, beginnerOnly: args.beginnerOnly, ...data, returned: data.issues.length }, null, 2));
    } else {
      out(formatText(args, data));
    }
    return 0;
  } catch (error) {
    // Never let a token reach the terminal, even if a library error message repeats it.
    for (const line of describeError(error)) err(token ? line.split(token).join('[redacted]') : line);
    return error instanceof UsageError ? 2 : 1;
  }
}
