import { findIssues, SearchError } from './github.js';

const form = document.getElementById('search');
const results = document.getElementById('results');
const tpl = document.getElementById('issue-tpl');
const RANGE_NAMES = { 1: 'day', 7: 'week', 30: 'month', 365: 'year' };
const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

// Decorative contribution-graph strip in the hero.
const art = document.querySelector('.grid-art');
for (let i = 0; i < 7 * 18; i++) {
  const cell = document.createElement('i');
  cell.dataset.level = [0, 0, 0, 1, 1, 2, 3, 4][Math.floor(Math.random() * 8)];
  art.append(cell);
}

function ago(iso) {
  const secs = (new Date(iso) - Date.now()) / 1000;
  for (const [unit, size] of [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(secs) >= size) return rtf.format(Math.round(secs / size), unit);
  }
  return 'just now';
}

const el = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text ?? '' });

function message(title, body) {
  const box = el('div', 'message');
  box.append(el('h2', '', title), el('p', '', body));
  results.replaceChildren(box);
}

function renderIssue(issue) {
  const node = tpl.content.cloneNode(true);
  node.querySelector('.repo').textContent = issue.repo;
  const time = node.querySelector('time');
  time.dateTime = issue.createdAt;
  time.textContent = ago(issue.createdAt);
  time.title = new Date(issue.createdAt).toLocaleString();
  const link = node.querySelector('.title');
  link.href = issue.url;
  link.textContent = issue.title;
  const excerpt = node.querySelector('.excerpt');
  if (issue.excerpt) excerpt.textContent = issue.excerpt;
  else excerpt.remove();
  const labels = node.querySelector('.labels');
  if (issue.beginner) labels.append(el('li', 'label beginner', 'Beginner-friendly'));
  for (const label of issue.labels) {
    const li = el('li', 'label', label.name);
    if (/^[0-9a-f]{6}$/i.test(label.color)) li.style.setProperty('--dot', `#${label.color}`);
    labels.append(li);
  }
  node.querySelector('.comments').textContent =
    issue.comments === 0 ? 'No comments yet' : `${issue.comments} comment${issue.comments === 1 ? '' : 's'}`;
  return node;
}

async function search(params) {
  const days = params.get('days');
  // A newer search cancels this one, so a slow old response can never overwrite newer results.
  inFlight?.abort();
  const controller = (inFlight = new AbortController());
  const button = form.querySelector('button');
  button.textContent = 'Searching…';
  form.setAttribute('aria-busy', 'true');
  results.setAttribute('aria-busy', 'true');
  results.replaceChildren(
    el('p', 'summary', `Checking recent issues in ${params.get('username')}’s starred repositories. This takes a few seconds.`),
    ...Array.from({ length: 3 }, () => el('div', 'skeleton')),
  );
  try {
    const data = await findIssues({
      username: params.get('username'),
      days: Number(days),
      beginnerOnly: params.get('beginner') === '1',
      signal: controller.signal,
    });
    if (data.starred === 0) {
      return message(`${params.get('username')} hasn’t starred any repositories`, 'Star a few projects you like on GitHub, then come back. Your stars decide what shows up here.');
    }
    if (data.issues.length === 0) {
      return message(
        `No new issues in the past ${RANGE_NAMES[days]}`,
        `Nothing new across ${data.starred} starred repositories. Try a longer time range${params.get('beginner') ? ' or include all issues' : ''}.`,
      );
    }
    const summary = el('p', 'summary');
    summary.append(
      el('strong', '', `${data.total.toLocaleString()} open issue${data.total === 1 ? '' : 's'}`),
      ` from the past ${RANGE_NAMES[days]} across your ${data.starred} starred repos`,
      data.total > data.issues.length ? `, showing the newest ${data.issues.length}` : '',
    );
    const list = el('ol', 'issues');
    list.append(...data.issues.map(renderIssue));
    results.replaceChildren(summary, list);
  } catch (err) {
    if (err instanceof SearchError) message(err.title, err.message);
    else if (err.name !== 'AbortError') message('Couldn’t reach GitHub', 'Check your connection and try again.');
  } finally {
    if (inFlight === controller) {
      button.textContent = 'Find issues';
      form.removeAttribute('aria-busy');
      results.removeAttribute('aria-busy');
    }
  }
}
let inFlight;

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const params = new URLSearchParams(new FormData(form));
  history.pushState(null, '', `?${params}`);
  search(params);
  // On small screens the results start below the fold; bring them into view so the search visibly starts.
  if (results.getBoundingClientRect().top > innerHeight * 0.8) results.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// Changing the range or the beginner toggle searches again straight away once there's a username.
form.addEventListener('change', (event) => {
  if (event.target.name !== 'username' && form.username.checkValidity()) form.requestSubmit();
});

// Results are shareable: restore the form from the URL and search straight away.
function fromUrl() {
  const params = new URLSearchParams(location.search);
  if (!params.get('username')) return results.replaceChildren();
  form.username.value = params.get('username');
  const range = form.querySelector(`input[name="days"][value="${CSS.escape(params.get('days') ?? '7')}"]`);
  if (range) range.checked = true;
  form.beginner.checked = params.get('beginner') === '1';
  search(new URLSearchParams(new FormData(form)));
}
addEventListener('popstate', fromUrl);
fromUrl();
