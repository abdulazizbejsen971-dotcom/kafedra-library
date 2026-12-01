import './guard.js';
import {
  mount, $, h, toast, notice, fmtDateLong, fmtDateShort, weekday, fmtSize, slugName, extOf, isISODate, nearestThursday,
  dropzone, confirmButton, plural, rid, normDays, normPlatoon, UPLOAD_EXT,
} from './common.js';
import { unlock, idleLogout, loginView, explain, wipe } from './session.js';
import { toB64, makeAuthBlob, passwordProblem } from './crypto.js';

const app = $('#app');
const DEPLOY_NOTE = 'Сохранено. На сайте изменения появятся примерно через 1 минуту.';
const MAX_FILE = 40 * 1024 * 1024;
const DAYS = 'data/days.json';
const PLATOON = 'data/platoon.json';

let S = null, G = null;
let tab = 'days';
let platoonDirty = false;
const OPEN = new Set();

// Не даём браузеру открыть файл, если его бросили мимо зоны загрузки
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());
addEventListener('beforeunload', (e) => { if (platoonDirty) { e.preventDefault(); e.returnValue = ''; } });

showLogin();

function showLogin() {
  const idle = new URLSearchParams(location.search).has('idle');
  mount(app, 
    idle ? notice('Сеанс завершён из-за бездействия. Войдите снова.', 'warn') : null,
    loginView({
      title: 'Режим редактирования',
      note: 'На чужом компьютере не сохраняйте пароль в браузере. По окончании нажмите «Выйти».',
      onUnlock: async (pw) => {
        const r = await unlock(pw);
        S = r.s; G = r.gh;
        history.replaceState(null, '', location.pathname);
        idleLogout(20, () => logout(true));
        renderShell();
      },
    }),
  );
}

function logout(idle = false) {
  platoonDirty = false;
  wipe(S); S = null; G = null;
  location.replace(location.pathname + (idle ? '?idle=1' : ''));
}

function renderShell() {
  const tabs = [['days', 'Занятия'], ['platoon', 'Взвод'], ['security', 'Пароль']];
  const panel = h('section', { class: 'panel' });
  mount(app, 
    h('div', { class: 'adminbar card' },
      h('div', null, h('b', null, 'Режим редактирования'), h('span', { class: 'muted small' }, ` · ${S.owner}/${S.repo}`)),
      h('div', { class: 'row' },
        h('a', { class: 'btn', href: 'vault.html' }, 'Личные дела'),
        h('button', { class: 'btn', type: 'button', onclick: () => logout() }, 'Выйти'))),
    h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([id, t]) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(id === tab),
      onclick: () => {
        if (id === tab) return;
        if (platoonDirty && tab === 'platoon') { toast('Во «Взводе» есть несохранённые изменения. Сохраните их.', 'err'); return; }
        tab = id; renderShell();
      },
    }, t))),
    panel,
  );
  ({ days: tabDays, platoon: tabPlatoon, security: tabSecurity })[tab](panel);
}

const splitTopics = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const loading = () => h('p', { class: 'muted' }, 'Загрузка…');

// ================= ЗАНЯТИЯ =================
async function tabDays(panel) {
  mount(panel, loading());
  let data;
  try { ({ data } = await G.getJSON(DAYS)); } catch (e) { mount(panel, notice(explain(e), 'err')); return; }
  const days = normDays(data).days.slice().sort((a, b) => b.date.localeCompare(a.date));
  mount(panel, 
    newDayForm(),
    h('h2', null, 'Все занятия'),
    days.length ? h('div', { class: 'list' }, days.map(dayEditor)) : h('p', { class: 'muted' }, 'Пока нет ни одного дня.'),
  );
}

function newDayForm() {
  const date = h('input', { type: 'date', required: true, value: nearestThursday(), id: 'nd-date' });
  const topics = h('textarea', { rows: 3, placeholder: 'Каждая тема с новой строки', id: 'nd-topics' });
  let files = [];
  const picked = h('ul', { class: 'picked' });
  const showPicked = () => mount(picked, ...files.map((f, i) => h('li', null,
    `${f.name} · ${fmtSize(f.size)} `,
    h('button', { class: 'x', type: 'button', 'aria-label': `Убрать ${f.name}`, onclick: () => { files.splice(i, 1); showPicked(); } }, '×'))));
  const dz = dropzone({ onFiles: (fs) => { files.push(...fs); showPicked(); } });
  const prog = h('div', { class: 'progress' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Создать день');
  return h('form', {
    class: 'card form',
    onsubmit: async (e) => {
      e.preventDefault();
      const d = date.value;
      if (!isISODate(d)) { toast('Укажите дату.', 'err'); return; }
      btn.disabled = true; btn.textContent = 'Сохраняю…';
      try {
        await G.update(DAYS, (cur) => {
          cur = normDays(cur);
          if (cur.days.some((x) => x.date === d)) throw new Error(`День ${fmtDateShort(d)} уже есть: добавьте файлы в нём ниже.`);
          cur.days.push({ date: d, topics: splitTopics(topics.value), files: [] });
          return cur;
        }, `Новый день ${d}`);
        OPEN.add(d);
        if (files.length) {
          const r = await uploadFiles(d, files, prog);
          if (r.failed) { toast(`День создан, но не загрузилось файлов: ${r.failed}. Добавьте их ещё раз.`, 'err', 9000); }
          else toast(DEPLOY_NOTE);
        } else toast(DEPLOY_NOTE);
        renderShell();
      } catch (ex) {
        toast(explain(ex), 'err', 9000);
        btn.disabled = false; btn.textContent = 'Создать день';
      }
    },
  },
  h('h2', null, 'Новый день'),
  h('div', { class: 'grid2' },
    h('div', null, h('label', { class: 'field', for: 'nd-date' }, 'Дата'), date),
    h('div', null, h('label', { class: 'field', for: 'nd-topics' }, 'Темы занятий'), topics)),
  dz, picked, prog,
  h('div', { class: 'row' }, btn));
}

async function uploadFiles(date, files, prog) {
  const { data } = await G.getJSON(DAYS);
  const day = normDays(data).days.find((x) => x.date === date);
  const used = new Set((day?.files || []).map((f) => f.path));
  const rows = files.map((f) => {
    const st = h('span', { class: 'pr-st' }, 'в очереди');
    const row = h('div', { class: 'prog-row' }, h('span', { class: 'pr-name' }, f.name), st);
    prog.append(row);
    return { row, st };
  });
  const added = [];
  let failed = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i], { row, st } = rows[i];
    if (!f.size) { st.textContent = 'пустой файл'; row.classList.add('err'); failed++; continue; }
    if (f.size > MAX_FILE) { st.textContent = 'больше 40 МБ'; row.classList.add('err'); failed++; continue; }
    if (!UPLOAD_EXT.has(extOf(f.name))) { st.textContent = 'такой тип файла загружать нельзя'; row.classList.add('err'); failed++; continue; }
    const { base, ext } = slugName(f.name);
    let path = `materials/${date}/${base}${ext}`;
    for (let n = 2; used.has(path); n++) path = `materials/${date}/${base}-${n}${ext}`;
    used.add(path);
    st.textContent = 'загружаю…';
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      await G.write(path, toB64(bytes), `Материал ${date}: ${f.name}`);
      added.push({ name: f.name, path, size: f.size });
      st.textContent = 'готово'; row.classList.add('ok');
    } catch (ex) {
      st.textContent = `ошибка: ${explain(ex)}`; row.classList.add('err'); failed++;
    }
  }
  if (added.length) {
    await G.update(DAYS, (cur) => {
      cur = normDays(cur);
      let d = cur.days.find((x) => x.date === date);
      if (!d) { d = { date, topics: [], files: [] }; cur.days.push(d); }
      d.files = d.files || [];
      for (const a of added) {
        const j = d.files.findIndex((x) => x.path === a.path);
        if (j >= 0) d.files[j] = a; else d.files.push(a);
      }
      return cur;
    }, `Файлы ${date}`);
  }
  return { added: added.length, failed };
}

function dayEditor(day) {
  const files = day.files || [];
  const topics = h('textarea', { rows: 3, id: `t-${day.date}` });
  topics.value = (day.topics || []).join('\n');
  const prog = h('div', { class: 'progress' });

  const saveTopics = h('button', {
    class: 'btn', type: 'button',
    onclick: async () => {
      saveTopics.disabled = true;
      try {
        await G.update(DAYS, (cur) => {
          cur = normDays(cur);
          const d = cur.days.find((x) => x.date === day.date);
          if (!d) throw new Error('День не найден. Обновите страницу.');
          d.topics = splitTopics(topics.value);
          return cur;
        }, `Темы ${day.date}`);
        toast(DEPLOY_NOTE);
      } catch (ex) { toast(explain(ex), 'err', 9000); }
      saveTopics.disabled = false;
    },
  }, 'Сохранить темы');

  const fileItems = files.map((f) => h('li', { class: 'efile' },
    h('span', { class: `ext ext-${extOf(f.name)}` }, extOf(f.name) || 'файл'),
    h('span', { class: 'ef-name' }, f.name, h('small', { class: 'muted' }, ` · ${fmtSize(f.size)}`)),
    confirmButton('Удалить', 'Точно?', async () => {
      try {
        await G.del(f.path, `Удалён файл ${day.date}: ${f.name}`);
        await G.update(DAYS, (cur) => {
          cur = normDays(cur);
          const d = cur.days.find((x) => x.date === day.date);
          if (d) d.files = (d.files || []).filter((x) => x.path !== f.path);
          return cur;
        }, `Удалён файл ${day.date}`);
        toast(DEPLOY_NOTE); renderShell();
      } catch (ex) { toast(explain(ex), 'err', 9000); }
    }, 'btn danger small')));

  const dz = dropzone({
    label: 'Добавить файлы: перетащите сюда или нажмите',
    onFiles: async (fs) => {
      try {
        const r = await uploadFiles(day.date, fs, prog);
        if (r.failed) toast(`Не загрузилось файлов: ${r.failed}. Остальные сохранены.`, 'err', 9000);
        else toast(DEPLOY_NOTE);
        setTimeout(renderShell, 1200);
      } catch (ex) { toast(explain(ex), 'err', 9000); }
    },
  });

  const delDay = confirmButton('Удалить день', 'Удалить день и все файлы?', async () => {
    try {
      for (const f of files) await G.del(f.path, `Удалён файл ${day.date}`);
      await G.update(DAYS, (cur) => {
        cur = normDays(cur);
        cur.days = cur.days.filter((x) => x.date !== day.date);
        return cur;
      }, `Удалён день ${day.date}`);
      OPEN.delete(day.date);
      toast(DEPLOY_NOTE); renderShell();
    } catch (ex) { toast(explain(ex), 'err', 9000); }
  });

  const det = h('details', { class: 'card dayed', open: OPEN.has(day.date) || null },
    h('summary', null,
      h('span', { class: 'mono' }, fmtDateShort(day.date)),
      h('span', { class: 'muted' }, ` ${weekday(day.date)}`),
      h('span', { class: 'badge' }, `${files.length} ${plural(files.length, 'файл', 'файла', 'файлов')}`)),
    h('p', { class: 'muted small' }, fmtDateLong(day.date)),
    h('label', { class: 'field', for: `t-${day.date}` }, 'Темы'), topics,
    h('div', { class: 'row' }, saveTopics),
    h('h3', null, 'Файлы'),
    files.length ? h('ul', { class: 'efiles' }, fileItems) : h('p', { class: 'muted' }, 'Файлов нет.'),
    dz, prog,
    h('div', { class: 'row end' }, delDay));
  det.addEventListener('toggle', () => { if (det.open) OPEN.add(day.date); else OPEN.delete(day.date); });
  return det;
}

// ================= ВЗВОД =================
async function tabPlatoon(panel) {
  mount(panel, loading());
  let data;
  try { ({ data } = await G.getJSON(PLATOON)); } catch (e) { mount(panel, notice(explain(e), 'err')); return; }
  const P = normPlatoon(data);
  platoonDirty = false;
  const status = h('span', { class: 'muted small' });
  const mark = () => { platoonDirty = true; status.textContent = 'Есть несохранённые изменения'; };

  const save = h('button', {
    class: 'btn primary', type: 'button',
    onclick: async () => {
      save.disabled = true;
      try {
        P.people = P.people.filter((p) => p.name.trim()).map((p) => ({ id: p.id, name: p.name.trim(), role: p.role.trim() }));
        await G.writeJSON(PLATOON, P, 'Список взвода');
        platoonDirty = false; status.textContent = '';
        toast(DEPLOY_NOTE); draw();
      } catch (ex) { toast(explain(ex), 'err', 9000); }
      save.disabled = false;
    },
  }, 'Сохранить');

  const inp = (value, onInput, cls, ph, label) => {
    const el = h('input', { class: cls, value, placeholder: ph, 'aria-label': label });
    el.addEventListener('input', () => onInput(el.value));
    return el;
  };

  function draw(focusLast = false) {
    const rows = P.people.map((p, i) => h('tr', null,
      h('td', { class: 'num' }, i + 1),
      h('td', { class: 'left' }, inp(p.name, (v) => { p.name = v; mark(); }, 'in-name', 'Фамилия Имя Отчество', `ФИО, строка ${i + 1}`)),
      h('td', { class: 'left' }, inp(p.role, (v) => { p.role = v; mark(); }, 'in-role', 'необязательно', `Должность, строка ${i + 1}`)),
      h('td', null, h('button', { class: 'x', type: 'button', title: 'Удалить', 'aria-label': `Удалить ${p.name || 'строку'}`, onclick: () => { P.people.splice(i, 1); mark(); draw(); } }, '×'))));
    mount(panel, 
      notice('Изменения сохраняются только кнопкой «Сохранить». Список виден всем на сайте.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', onclick: () => { P.people.push({ id: rid(), name: '', role: '' }); mark(); draw(true); } }, '+ Добавить'),
        h('button', { class: 'btn', type: 'button', onclick: () => { P.people.sort((a, b) => a.name.localeCompare(b.name, 'ru')); mark(); draw(); } }, 'По алфавиту')),
      P.people.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'edit' },
          h('thead', null, h('tr', null, h('th', { class: 'num' }, '№'), h('th', { class: 'left' }, 'ФИО'), h('th', { class: 'left' }, 'Должность'), h('th', null, ''))),
          h('tbody', null, rows)))
        : h('p', { class: 'muted' }, 'Список пуст. Нажмите «+ Добавить».'),
      h('div', { class: 'row savebar' }, save, status),
    );
    if (focusLast) panel.querySelector('tbody tr:last-child .in-name')?.focus();
  }
  draw();
}

// ================= ПАРОЛЬ =================
function tabSecurity(panel) {
  const p1 = h('input', { type: 'password', autocomplete: 'new-password', id: 'np1' });
  const p2 = h('input', { type: 'password', autocomplete: 'new-password', id: 'np2' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Сменить пароль');
  mount(panel, 
    h('form', {
      class: 'card form',
      onsubmit: async (e) => {
        e.preventDefault();
        if (p1.value.length < 8) { toast('Пароль должен быть не короче 8 символов.', 'err'); return; }
        if (p1.value !== p2.value) { toast('Пароли не совпадают.', 'err'); return; }
        const weak = passwordProblem(p1.value);
        if (weak) toast(`Пароль слабый: ${weak} Сохраняю, как вы выбрали.`, 'err', 9000);
        btn.disabled = true; btn.textContent = 'Шифрую…';
        try {
          const blob = await makeAuthBlob({ ...S, password: p1.value });
          await G.writeJSON('data/auth.json', blob, 'Смена пароля');
          p1.value = ''; p2.value = '';
          toast('Пароль изменён. Новый пароль начнёт работать примерно через 1 минуту.', 'ok', 8000);
        } catch (ex) { toast(explain(ex), 'err', 9000); }
        btn.disabled = false; btn.textContent = 'Сменить пароль';
      },
    },
    h('h2', null, 'Смена пароля редактора'),
    h('p', { class: 'muted' }, 'Токен перешифруется новым паролем. Пароль личных дел меняется отдельно, на странице «Личные дела».'),
    h('label', { class: 'field', for: 'np1' }, 'Новый пароль (от 8 символов, лучше длиннее)'), p1,
    h('label', { class: 'field', for: 'np2' }, 'Повторите'), p2,
    h('div', { class: 'row' }, btn)),
    h('div', { class: 'card' },
      h('h2', null, 'Токен GitHub'),
      h('p', null, 'Когда токен истечёт, создайте новый на GitHub и откройте ', h('a', { href: 'setup.html' }, 'setup.html'),
        '. Личные дела при этом не затрагиваются.')),
  );
}
