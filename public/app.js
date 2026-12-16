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
  results.replaceChildren(...Array.from({ length: 3 }, () => el('div', 'skeleton')));
  results.setAttribute('aria-busy', 'true');
  try {
    const res = await fetch(`/api/issues?${params}`);
    const data = await res.json();
    if (!res.ok) return message('Something went wrong', data.error);
    if (data.starred === 0) {
      return message(`${params.get('username')} hasn’t starred any repositories`, 'Star a few projects you like on GitHub, then come back. Your stars decide what shows up here.');
    }
    if (data.issues.length === 0) {
      return message(
        `No new issues in the past ${RANGE_NAMES[days]}`,
        `Nothing new across ${data.starred} starred repositories. Try a longer time range${params.get('beginner') ? ' or include all issues' : ''}.`,
      );
    }
    const repos = new Set(data.issues.map((i) => i.repo)).size;
    const summary = el('p', 'summary');
    summary.append(
      el('strong', '', `${data.issues.length} open issue${data.issues.length === 1 ? '' : 's'}`),
      ` across ${repos} repo${repos === 1 ? '' : 's'}, opened in the past ${RANGE_NAMES[days]}`,
    );
    const list = el('ol', 'issues');
    list.append(...data.issues.map(renderIssue));
    results.replaceChildren(summary, list);
  } catch {
    message('Couldn’t connect', 'Check your connection and try again.');
  } finally {
    results.removeAttribute('aria-busy');
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const params = new URLSearchParams(new FormData(form));
  history.pushState(null, '', `?${params}`);
  search(params);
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
