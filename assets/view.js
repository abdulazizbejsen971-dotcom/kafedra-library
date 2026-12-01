import { mount, $, h, applySite } from './common.js';

applySite();
const app = $('#app');
const p = new URLSearchParams(location.search);
const path = p.get('f') || '';
const name = p.get('n') || path.split('/').pop();
const back = h('a', { class: 'back', href: './' }, '← Назад');
back.addEventListener('click', (e) => {
  if (history.length > 1) { e.preventDefault(); history.back(); }
});

if (!/^materials\/[A-Za-z0-9._\-/]+$/.test(path) || path.includes('..')) {
  mount(app, back, h('p', { class: 'notice err' }, 'Неверная ссылка на файл.'));
} else {
  const abs = new URL(path, location.href).href;
  const embed = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(abs)}`;
  const full = `https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(abs)}`;
  const local = ['localhost', '127.0.0.1', ''].includes(location.hostname);
  document.title = `${name} — просмотр`;
  mount(app, 
    back,
    h('div', { class: 'page-head' }, h('h1', { class: 'file-title' }, name)),
    h('div', { class: 'row' },
      h('a', { class: 'btn primary', href: path, download: name }, '↓ Скачать'),
      h('a', { class: 'btn', href: full, target: '_blank', rel: 'noopener' }, 'Открыть во весь экран')),
    local ? h('p', { class: 'notice warn' }, 'Просмотр через Office Online работает только на опубликованном сайте (GitHub Pages), а не на локальном компьютере.') : null,
    h('div', { class: 'viewer' }, h('iframe', { src: embed, title: `Просмотр: ${name}`, allowfullscreen: true, loading: 'eager' })),
    h('p', { class: 'muted small' }, 'Если презентация не открылась за 20–30 секунд, нажмите «Скачать». Новый файл появляется в просмотрщике примерно через минуту после загрузки.'),
  );
}
