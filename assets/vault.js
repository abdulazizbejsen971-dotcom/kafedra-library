// Личные дела: удостоверения, автобиографии, сканы.
// Всё шифруется в браузере ключом dk ДО отправки в репозиторий.
// В репозитории: vault/index.json (зашифрованная карточка всех людей) и vault/files/<случайное>.bin.
// Имена файлов, ФИО и сообщения коммитов не раскрывают содержимое.
import './guard.js';
import { mount, $, h, toast, notice, fmtSize, norm, highlight, dropzone, confirmButton, rid, plural } from './common.js';
import { unlock, unlockVault, idleLogout, loginView, explain, wipe } from './session.js';
import { toB64, encryptBytes, decryptBytes, encryptJSON, decryptJSON, makeVaultKeyBlob, openVaultKeyBlob, passwordProblem } from './crypto.js';

const app = $('#app');
const INDEX = 'vault/index.json';
const AAD_INDEX = 'vault-index-v1';
const AAD_FILE = 'vault-file-v1';
const MAX_FILE = 20 * 1024 * 1024;
const CATS = ['Удостоверение', 'Автобиография', 'Фото', 'Другое'];
const SAFE_IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

let S = null, G = null, K = null, V = null;
let current = null; // id открытой карточки
let dirty = false;
const urls = new Set();

addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());
addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

showLogin();

function showLogin() {
  const idle = new URLSearchParams(location.search).has('idle');
  mount(app, 
    idle ? notice('Сеанс завершён из-за бездействия. Войдите снова.', 'warn') : null,
    loginView({
      title: 'Личные дела',
      note: 'Закрытый раздел. Нужны оба пароля. Пароль личных дел вводите только на своём устройстве.',
      fields: [{ id: 'pw', label: 'Пароль редактора' }, { id: 'vpw', label: 'Пароль личных дел' }],
      onUnlock: async (pw, vpw) => {
        const r = await unlock(pw);
        const v = await unlockVault(r.gh, vpw);
        S = r.s; G = r.gh; S.dk = v.dk; K = v.key;
        await loadIndex();
        history.replaceState(null, '', location.pathname);
        idleLogout(15, () => logout(true));
        renderList();
      },
    }),
  );
}

function logout(idle = false) {
  dirty = false;
  for (const u of urls) URL.revokeObjectURL(u);
  wipe(S); S = null; G = null; K = null; V = null;
  location.replace(location.pathname + (idle ? '?idle=1' : ''));
}

async function loadIndex() {
  const { data } = await G.getJSON(INDEX);
  if (!data) { V = { v: 1, people: [] }; return; }
  try { V = await decryptJSON(K, data.data, AAD_INDEX); } catch {
    throw new Error('Не удалось расшифровать личные дела: ключ был сброшен при повторной настройке. Старые записи недоступны.');
  }
  if (!Array.isArray(V.people)) V.people = [];
}

async function saveIndex() {
  const blob = { v: 1, data: await encryptJSON(K, V, AAD_INDEX), updated: new Date().toISOString() };
  await G.writeJSON(INDEX, blob, 'Личные дела: обновление');
}

function bar() {
  return h('div', { class: 'adminbar card' },
    h('div', null, h('b', null, 'Личные дела'), h('span', { class: 'muted small' }, ' · зашифровано')),
    h('div', { class: 'row' },
      h('a', { class: 'btn', href: 'admin.html' }, 'Редактор сайта'),
      h('button', { class: 'btn', type: 'button', onclick: () => logout() }, 'Выйти')));
}

// ---------- Список ----------
function renderList() {
  current = null;
  const q = h('input', { type: 'search', placeholder: 'Поиск по ФИО', autocomplete: 'off', 'aria-label': 'Поиск по ФИО' });
  const list = h('div', { class: 'list' });
  const draw = () => {
    const query = norm(q.value.trim());
    const people = V.people.slice().sort((a, b) => a.name.localeCompare(b.name, 'ru'))
      .filter((p) => !query || norm(p.name).includes(query) || norm(p.unit).includes(query));
    mount(list, ...(people.length ? people.map((p) => h('button', { class: 'person card', type: 'button', onclick: () => renderPerson(p.id) },
      h('b', null, highlight(p.name || 'Без имени', query)),
      h('span', { class: 'muted small' }, [p.unit, `${p.files.length} ${plural(p.files.length, 'файл', 'файла', 'файлов')}`, p.bio ? 'есть автобиография' : ''].filter(Boolean).join(' · '))))
      : [h('p', { class: 'empty' }, V.people.length ? 'Никого не найдено.' : 'Пока пусто. Добавьте первого человека.')]));
  };
  q.addEventListener('input', draw);
  const add = h('button', {
    class: 'btn primary', type: 'button',
    onclick: () => {
      const p = { id: rid(12), name: '', unit: '', birth: '', phone: '', notes: '', bio: '', files: [] };
      V.people.push(p);
      renderPerson(p.id, true);
    },
  }, '+ Добавить человека');
  mount(app,
    bar(),
    notice('Удостоверения, автобиографии и сканы шифруются в этом браузере до отправки на GitHub. Если пароль забыт, восстановить данные невозможно.'),
    h('div', { class: 'row' }, add),
    h('div', { class: 'search' }, q),
    list,
    vaultPasswordForm(),
  );
  draw();
}

// Смена пароля личных дел: перешифровывается только ключ, сами данные не трогаются
function vaultPasswordForm() {
  const cur = h('input', { type: 'password', autocomplete: 'off', id: 'vp-cur' });
  const n1 = h('input', { type: 'password', autocomplete: 'new-password', id: 'vp-n1' });
  const n2 = h('input', { type: 'password', autocomplete: 'new-password', id: 'vp-n2' });
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Сменить пароль личных дел');
  return h('details', { class: 'card adv' }, h('summary', null, 'Сменить пароль личных дел'),
    h('form', {
      class: 'form',
      onsubmit: async (e) => {
        e.preventDefault();
        const problem = passwordProblem(n1.value);
        if (problem) { toast(problem, 'err', 8000); return; }
        if (n1.value !== n2.value) { toast('Новые пароли не совпадают.', 'err'); return; }
        btn.disabled = true;
        try {
          const { data } = await G.getJSON('vault/key.json');
          const dk = await openVaultKeyBlob(data, cur.value); // проверка текущего пароля
          await G.writeJSON('vault/key.json', await makeVaultKeyBlob({ dk, password: n1.value }), 'Личные дела: ключ');
          dk.fill(0);
          cur.value = ''; n1.value = ''; n2.value = '';
          toast('Пароль личных дел изменён.');
        } catch (ex) { toast(explain(ex), 'err', 8000); }
        btn.disabled = false;
      },
    },
    h('label', { class: 'field', for: 'vp-cur' }, 'Текущий пароль личных дел'), cur,
    h('label', { class: 'field', for: 'vp-n1' }, 'Новый пароль'), n1,
    h('label', { class: 'field', for: 'vp-n2' }, 'Повторите'), n2,
    h('div', { class: 'row' }, btn)));
}

// ---------- Карточка ----------
function renderPerson(id, isNew = false) {
  const p = V.people.find((x) => x.id === id);
  if (!p) { renderList(); return; }
  current = id;
  dirty = isNew;
  const fields = [
    ['name', 'ФИО', 'input'], ['unit', 'Взвод / отделение', 'input'], ['birth', 'Дата рождения', 'input'],
    ['phone', 'Телефон', 'input'], ['notes', 'Заметки', 'textarea'], ['bio', 'Автобиография', 'textarea'],
  ];
  const els = {};
  const title = h('h1', null, p.name || 'Новый человек');
  const form = h('div', { class: 'card form' },
    fields.map(([k, label, tag]) => {
      const el = h(tag, { id: `f-${k}`, rows: tag === 'textarea' ? (k === 'bio' ? 12 : 3) : null, type: k === 'birth' ? 'date' : (k === 'phone' ? 'tel' : null) });
      el.value = p[k] || '';
      el.addEventListener('input', () => { dirty = true; });
      els[k] = el;
      return [h('label', { class: 'field', for: `f-${k}` }, label), el];
    }));

  const save = h('button', {
    class: 'btn primary', type: 'button',
    onclick: async () => {
      if (!els.name.value.trim()) { toast('Укажите ФИО.', 'err'); els.name.focus(); return; }
      save.disabled = true; save.textContent = 'Шифрую и сохраняю…';
      const backup = { ...p };
      for (const [k] of fields) p[k] = els[k].value.trim();
      try { await saveIndex(); dirty = false; isNew = false; title.textContent = p.name; toast('Сохранено.'); } catch (ex) { Object.assign(p, backup); toast(explain(ex), 'err', 9000); }
      save.disabled = false; save.textContent = 'Сохранить';
    },
  }, 'Сохранить');

  const backBtn = h('button', {
    class: 'btn', type: 'button',
    onclick: () => {
      if (dirty && !backBtn.dataset.armed) { backBtn.dataset.armed = '1'; backBtn.textContent = 'Выйти без сохранения?'; return; }
      if (isNew && !p.name) V.people = V.people.filter((x) => x.id !== p.id);
      dirty = false; renderList();
    },
  }, '← К списку');

  const preview = h('div', { class: 'preview' });
  const filesBox = h('div');
  const cat = h('select', { id: 'f-cat', 'aria-label': 'Тип документа' }, CATS.map((c) => h('option', { value: c }, c)));
  const prog = h('div', { class: 'progress' });
  const dz = dropzone({
    label: 'Добавить сканы или фото: перетащите или нажмите',
    onFiles: async (fs) => {
      if (!p.name && !els.name.value.trim()) { toast('Сначала укажите ФИО и сохраните карточку.', 'err'); return; }
      if (dirty) for (const [k] of fields) p[k] = els[k].value.trim();
      await uploadVaultFiles(p, fs, cat.value, prog);
      dirty = false;
      drawFiles();
    },
  });

  function drawFiles() {
    mount(filesBox, p.files.length
      ? h('ul', { class: 'efiles' }, p.files.map((f) => h('li', { class: 'efile' },
        h('span', { class: 'badge' }, f.cat),
        h('span', { class: 'ef-name' }, f.name, h('small', { class: 'muted' }, ` · ${fmtSize(f.size)}`)),
        h('span', { class: 'row' },
          h('button', { class: 'btn small', type: 'button', onclick: () => openFile(f, preview, false) }, 'Открыть'),
          h('button', { class: 'btn small', type: 'button', onclick: () => openFile(f, preview, true) }, 'Скачать'),
          confirmButton('Удалить', 'Точно?', async () => {
            const before = p.files.slice();
            p.files = p.files.filter((x) => x.id !== f.id);
            try { await saveIndex(); await G.del(f.path, 'Личные дела: удаление'); toast('Файл удалён.'); } catch (ex) { p.files = before; toast(explain(ex), 'err', 9000); }
            drawFiles();
          }, 'btn danger small')))))
      : h('p', { class: 'muted' }, 'Файлов нет.'));
  }

  const delPerson = confirmButton('Удалить карточку', 'Удалить карточку и все файлы?', async () => {
    try {
      const files = p.files.slice();
      V.people = V.people.filter((x) => x.id !== p.id);
      await saveIndex();
      for (const f of files) await G.del(f.path, 'Личные дела: удаление');
      dirty = false; toast('Карточка удалена.'); renderList();
    } catch (ex) { toast(explain(ex), 'err', 9000); }
  });

  mount(app, 
    bar(),
    h('div', { class: 'row' }, backBtn),
    h('div', { class: 'page-head' }, title),
    form,
    h('div', { class: 'row savebar' }, save),
    h('h2', null, 'Документы'),
    h('div', { class: 'row' }, h('label', { class: 'field inline', for: 'f-cat' }, 'Тип'), cat),
    dz, prog, filesBox, preview,
    h('div', { class: 'row end' }, delPerson),
  );
  drawFiles();
  if (isNew) els.name.focus();
}

async function uploadVaultFiles(p, files, cat, prog) {
  let ok = 0;
  for (const f of files) {
    const st = h('span', { class: 'pr-st' }, 'шифрую…');
    const row = h('div', { class: 'prog-row' }, h('span', { class: 'pr-name' }, f.name), st);
    prog.append(row);
    if (f.size > MAX_FILE) { st.textContent = 'больше 20 МБ'; row.classList.add('err'); continue; }
    try {
      const plain = new Uint8Array(await f.arrayBuffer());
      const sealed = await encryptBytes(K, plain, AAD_FILE);
      plain.fill(0);
      const path = `vault/files/${rid(32)}.bin`;
      st.textContent = 'загружаю…';
      await G.write(path, toB64(sealed), 'Личные дела: файл');
      p.files.push({ id: rid(12), path, name: f.name, type: f.type || 'application/octet-stream', size: f.size, cat, added: new Date().toISOString() });
      await saveIndex();
      st.textContent = 'готово'; row.classList.add('ok'); ok++;
    } catch (ex) {
      st.textContent = `ошибка: ${explain(ex)}`; row.classList.add('err');
    }
  }
  if (ok) toast(`Загружено и зашифровано: ${ok}.`);
}

async function openFile(f, preview, download) {
  mount(preview, h('p', { class: 'muted' }, 'Расшифровываю…'));
  try {
    const sealed = await G.getRaw(f.path);
    const plain = await decryptBytes(K, sealed, AAD_FILE);
    // В браузере открываем только безопасные типы. Остальное (html, svg, js…) — только скачивание,
    // и без типа, чтобы браузер не попытался его выполнить.
    const inlineImage = SAFE_IMAGES.has(f.type);
    const inlineDoc = f.type === 'application/pdf' || f.type === 'text/plain';
    const url = URL.createObjectURL(new Blob([plain], { type: download || !(inlineImage || inlineDoc) ? 'application/octet-stream' : f.type }));
    urls.add(url);
    if (download || !(inlineImage || inlineDoc)) {
      const a = h('a', { href: url, download: f.name });
      document.body.append(a); a.click(); a.remove();
      mount(preview);
      return;
    }
    if (inlineImage) {
      mount(preview, h('div', { class: 'card' },
        h('div', { class: 'row' }, h('b', null, f.name), h('button', { class: 'btn small', type: 'button', onclick: () => mount(preview) }, 'Закрыть')),
        h('img', { src: url, alt: f.name, class: 'scan' })));
    } else {
      window.open(url, '_blank', 'noopener');
      mount(preview);
    }
  } catch (ex) {
    mount(preview, notice(`Не удалось открыть: ${explain(ex)}`, 'err'));
  }
}
