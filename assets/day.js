import { mount, $, h, loadData, normDays, applySite, fmtDateLong, fmtDateShort, weekday, isISODate, extOf, fmtSize, OFFICE_EXT, BROWSER_EXT, plural } from './common.js';

applySite();
const app = $('#app');
const date = new URLSearchParams(location.search).get('d');

const back = h('a', { class: 'back', href: './' }, '← Все занятия');

if (!isISODate(date)) {
  mount(app, back, h('p', { class: 'notice err' }, 'Неверная ссылка на день.'));
} else {
  try {
    const days = normDays(await loadData('data/days.json')).days.slice().sort((a, b) => a.date.localeCompare(b.date));
    const i = days.findIndex((d) => d.date === date);
    if (i < 0) mount(app, back, h('p', { class: 'notice err' }, `Занятия ${fmtDateShort(date)} нет. Возможно, его удалили или оно ещё не опубликовано (подождите минуту).`));
    else render(days[i], days[i - 1], days[i + 1]);
  } catch {
    mount(app, back, h('p', { class: 'notice err' }, 'Не удалось загрузить данные. Обновите страницу.'));
  }
}

function render(day, prev, next) {
  document.title = `${fmtDateShort(day.date)} — Учебные материалы`;
  const topics = day.topics || [];
  const files = day.files || [];
  mount(app, 
    back,
    h('div', { class: 'page-head' },
      h('p', { class: 'kicker' }, weekday(day.date)),
      h('h1', null, fmtDateLong(day.date))),
    h('h2', null, 'Темы'),
    topics.length ? h('ol', { class: 'card topic-list' }, topics.map((t) => h('li', null, t))) : h('p', { class: 'muted' }, 'Темы не указаны.'),
    h('h2', null, `Материалы · ${files.length} ${plural(files.length, 'файл', 'файла', 'файлов')}`),
    files.length ? h('div', { class: 'list' }, files.map(fileRow)) : h('p', { class: 'muted' }, 'Файлов пока нет.'),
    h('nav', { class: 'pager', 'aria-label': 'Соседние занятия' },
      prev ? h('a', { class: 'btn', href: `day.html?d=${prev.date}` }, `← ${fmtDateShort(prev.date)}`) : h('span'),
      next ? h('a', { class: 'btn', href: `day.html?d=${next.date}` }, `${fmtDateShort(next.date)} →`) : h('span')),
  );
}

function fileRow(f) {
  const ext = extOf(f.name) || extOf(f.path);
  const safe = /^materials\/[A-Za-z0-9._\-/]+$/.test(f.path) && !f.path.includes('..');
  if (!safe) return null;
  let view = null;
  if (OFFICE_EXT.has(ext)) {
    view = h('a', { class: 'btn', href: `view.html?f=${encodeURIComponent(f.path)}&n=${encodeURIComponent(f.name)}` }, '▶ Смотреть');
  } else if (BROWSER_EXT.has(ext)) {
    view = h('a', { class: 'btn', href: f.path, target: '_blank', rel: 'noopener' }, '▶ Смотреть');
  }
  return h('div', { class: 'file card' },
    h('span', { class: `ext ext-${ext}` }, ext || 'файл'),
    h('div', { class: 'file-name' }, h('b', null, f.name), h('small', { class: 'muted' }, fmtSize(f.size))),
    h('div', { class: 'actions' },
      view,
      h('a', { class: 'btn primary', href: f.path, download: f.name }, '↓ Скачать')));
}
