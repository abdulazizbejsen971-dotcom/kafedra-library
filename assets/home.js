import { mount, $, h, loadData, normDays, applySite, fmtDateLong, weekday, dayNum, monShort, yearOf, norm, highlight, plural, todayISO } from './common.js';

applySite();
const app = $('#app');
const q = h('input', { type: 'search', id: 'q', placeholder: 'Поиск по темам и файлам', autocomplete: 'off', 'aria-label': 'Поиск по темам и файлам' });
const list = h('div', { class: 'list' });
const count = h('p', { class: 'muted small' });
mount(app, 
  h('div', { class: 'page-head' }, h('h1', null, 'Занятия'), h('p', { class: 'muted' }, 'Материалы по датам, сначала новые.')),
  h('div', { class: 'search' }, q),
  count,
  list,
);

let days = [];
try {
  days = normDays(await loadData('data/days.json')).days.slice().sort((a, b) => b.date.localeCompare(a.date));
  render();
} catch {
  mount(list, h('p', { class: 'notice err' }, 'Не удалось загрузить список занятий. Обновите страницу.'));
}

q.addEventListener('input', render);
const initial = new URLSearchParams(location.search).get('q');
if (initial) { q.value = initial; render(); }

function render() {
  const query = norm(q.value.trim());
  const today = todayISO();
  const items = [];
  for (const d of days) {
    const topics = d.topics || [];
    const files = d.files || [];
    let matchedTopics = topics, matchedFiles = [];
    if (query) {
      matchedTopics = topics.filter((t) => norm(t).includes(query));
      matchedFiles = files.filter((f) => norm(f.name).includes(query));
      if (!matchedTopics.length && !matchedFiles.length) continue;
    }
    items.push(dayCard(d, query, matchedTopics, matchedFiles, d.date === today));
  }
  count.textContent = query ? `Найдено: ${items.length} ${plural(items.length, 'день', 'дня', 'дней')}` : '';
  if (!items.length) {
    mount(list, h('p', { class: 'empty' }, query ? 'Ничего не найдено.' : 'Занятий пока нет.'));
    return;
  }
  mount(list, ...items);
}

function dayCard(d, query, topics, files, isToday) {
  const n = (d.files || []).length;
  const shownTopics = query ? topics : topics.slice(0, 3);
  const more = !query && topics.length > 3 ? h('li', { class: 'muted' }, `и ещё ${topics.length - 3}`) : null;
  return h('a', { class: 'day card', href: `day.html?d=${encodeURIComponent(d.date)}` },
    h('div', { class: 'datebox', 'aria-hidden': 'true' },
      h('span', { class: 'd' }, dayNum(d.date)), h('span', { class: 'm' }, monShort(d.date)), h('span', { class: 'y' }, yearOf(d.date))),
    h('div', { class: 'day-body' },
      h('div', { class: 'day-title' }, h('b', null, fmtDateLong(d.date)), h('span', { class: 'muted' }, ` · ${weekday(d.date)}`),
        isToday ? h('span', { class: 'badge today' }, 'сегодня') : null),
      shownTopics.length ? h('ul', { class: 'topics' }, shownTopics.map((t) => h('li', null, highlight(t, query))), more) : null,
      files.length ? h('ul', { class: 'found-files' }, files.map((f) => h('li', null, '▸ ', highlight(f.name, query)))) : null),
    h('span', { class: 'badge' }, `${n} ${plural(n, 'файл', 'файла', 'файлов')}`));
}
