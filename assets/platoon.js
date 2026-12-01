import { mount, $, h, loadData, normPlatoon, applySite, norm, highlight, plural } from './common.js';

applySite();
const app = $('#app');
const q = h('input', { type: 'search', placeholder: 'Поиск по ФИО', autocomplete: 'off', 'aria-label': 'Поиск по ФИО' });
const body = h('div');
mount(app, h('div', { class: 'page-head' }, h('h1', null, 'Взвод')), h('div', { class: 'search' }, q), body);

let people = [];
try {
  people = normPlatoon(await loadData('data/platoon.json')).people;
  render();
} catch {
  mount(body, h('p', { class: 'notice err' }, 'Не удалось загрузить список. Обновите страницу.'));
}
q.addEventListener('input', render);

function render() {
  const query = norm(q.value.trim());
  const rows = people
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => !query || norm(p.name).includes(query) || norm(p.role).includes(query));
  if (!people.length) { mount(body, h('p', { class: 'empty' }, 'Список взвода пока пуст.')); return; }
  mount(body, 
    h('p', { class: 'muted small' }, `${people.length} ${plural(people.length, 'человек', 'человека', 'человек')}`),
    rows.length
      ? h('div', { class: 'table-wrap' }, h('table', { class: 'roster' },
        h('thead', null, h('tr', null, h('th', { class: 'num' }, '№'), h('th', { class: 'left' }, 'ФИО'), h('th', { class: 'left' }, 'Должность'))),
        h('tbody', null, rows.map(({ p, i }) => h('tr', null,
          h('td', { class: 'num' }, i + 1),
          h('td', { class: 'left' }, highlight(p.name, query)),
          h('td', { class: 'left muted' }, highlight(p.role, query)))))))
      : h('p', { class: 'empty' }, 'Никого не найдено.'),
  );
}
