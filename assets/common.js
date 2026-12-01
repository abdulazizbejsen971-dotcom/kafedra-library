// Общие утилиты для всех страниц. Никакого innerHTML с данными — только DOM-узлы.

export const $ = (sel, root = document) => root.querySelector(sel);

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of kids.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Заменить содержимое, пропуская null/false (replaceChildren превратил бы null в текст «null»)
export function mount(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
}

// ---------- Даты ----------
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

export function parseISO(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return new Date(NaN);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt : new Date(NaN);
}
export const isISODate = (s) => !Number.isNaN(parseISO(s).getTime());
export const fmtDateLong = (s) => { const d = parseISO(s); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export const fmtDateShort = (s) => String(s).split('-').reverse().join('.');
export const weekday = (s) => WEEKDAYS[parseISO(s).getUTCDay()];
export const dayNum = (s) => parseISO(s).getUTCDate();
export const monShort = (s) => MONTHS_SHORT[parseISO(s).getUTCMonth()];
export const yearOf = (s) => parseISO(s).getUTCFullYear();

const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayISO = () => isoLocal(new Date());
export function nearestThursday() {
  const d = new Date();
  d.setDate(d.getDate() + ((4 - d.getDay() + 7) % 7));
  return isoLocal(d);
}
export const todayShort = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`; };

// ---------- Текст ----------
export function fmtSize(n) {
  if (!Number.isFinite(n)) return '';
  if (n < 1024) return `${n} Б`;
  if (n < 1048576) return `${Math.round(n / 1024)} КБ`;
  return `${(n / 1048576).toFixed(1).replace('.', ',')} МБ`;
}
export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
export const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
export function extOf(name) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}
export const OFFICE_EXT = new Set(['ppt', 'pptx', 'pps', 'ppsx', 'doc', 'docx', 'xls', 'xlsx']);
export const BROWSER_EXT = new Set(['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'mp4', 'txt']);
// Что можно загружать в «Занятия». Нет html/svg/js/xml: такие файлы выполнились бы на домене сайта.
export const UPLOAD_EXT = new Set(['ppt', 'pptx', 'pps', 'ppsx', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'odp', 'odt', 'ods', 'rtf', 'txt', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'mp4', 'mp3', 'zip', 'rar', '7z']);

// Подсветка совпадения (q уже нормализован)
export function highlight(text, q) {
  text = String(text || '');
  if (!q) return [text];
  const n = norm(text);
  if (n.length !== text.length) return [text];
  const out = [];
  let i = 0, idx;
  while ((idx = n.indexOf(q, i)) !== -1) {
    if (idx > i) out.push(text.slice(i, idx));
    out.push(h('mark', null, text.slice(idx, idx + q.length)));
    i = idx + q.length;
  }
  if (i < text.length) out.push(text.slice(i));
  return out;
}

// Безопасное имя файла для репозитория (латиница, цифры, дефисы)
const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', ә: 'a', ғ: 'g', қ: 'k', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i' };
export function slugName(name) {
  const ext = extOf(name);
  const base = (ext ? name.slice(0, -(ext.length + 1)) : name).toLowerCase();
  let s = '';
  for (const ch of base) s += TR[ch] ?? ch;
  s = s.normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  return { base: s || 'file', ext: ext ? `.${ext}` : '' };
}

export const rid = (n = 8) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, n);

// ---------- Данные ----------
export async function loadData(path) {
  const r = await fetch(`${path}?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
export const normDays = (d) => (d && Array.isArray(d.days) ? d : { days: [] });
export const normPlatoon = (p) => ({
  people: Array.isArray(p?.people) ? p.people.map((x) => ({ id: x.id || rid(), name: String(x.name || ''), role: String(x.role || '') })) : [],
});

export async function applySite() {
  try {
    const s = await loadData('data/site.json');
    if (s.title) { const b = $('.brand b'); if (b) b.textContent = s.title; }
    if (s.subtitle) { const sm = $('.brand small'); if (sm) sm.textContent = s.subtitle; }
  } catch { /* необязательный файл */ }
}

// ---------- UI-элементы ----------
export function toast(msg, kind = 'ok', ms = 5000) {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts', class: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
  const t = h('div', { class: `toast ${kind}` }, msg);
  box.append(t);
  setTimeout(() => t.remove(), ms);
}

export function notice(text, kind = '') {
  return h('p', { class: `notice ${kind}` }, text);
}

// Кнопка удаления с подтверждением вторым нажатием (без системных диалогов)
export function confirmButton(label, confirmLabel, action, cls = 'btn danger') {
  const b = h('button', { class: cls, type: 'button' }, label);
  let armed = false, t;
  b.addEventListener('click', async () => {
    if (!armed) {
      armed = true; b.textContent = confirmLabel; b.classList.add('armed');
      t = setTimeout(() => { armed = false; b.textContent = label; b.classList.remove('armed'); }, 4000);
      return;
    }
    clearTimeout(t); armed = false; b.disabled = true; b.textContent = 'Удаляю…';
    try { await action(); } finally { b.disabled = false; b.textContent = label; b.classList.remove('armed'); }
  });
  return b;
}

export function dropzone({ label = 'Перетащите файлы сюда или нажмите, чтобы выбрать', multiple = true, accept, onFiles }) {
  const input = h('input', { type: 'file', class: 'visually-hidden', multiple: multiple || null, accept: accept || null });
  const z = h('label', { class: 'dropzone' }, input, h('span', { class: 'dz-icon', 'aria-hidden': 'true' }, '⇪'), h('span', null, label));
  input.addEventListener('change', () => { const fs = [...input.files]; input.value = ''; if (fs.length) onFiles(fs); });
  for (const ev of ['dragenter', 'dragover']) z.addEventListener(ev, (e) => { e.preventDefault(); z.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) z.addEventListener(ev, (e) => { e.preventDefault(); z.classList.remove('over'); });
  z.addEventListener('drop', (e) => { const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) onFiles(fs); });
  return z;
}
