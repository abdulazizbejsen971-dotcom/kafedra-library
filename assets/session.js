// Вход по паролю: расшифровка токена и ключей только в памяти страницы.
// Ничего не пишется в localStorage/sessionStorage/cookies.
import { h } from './common.js';
import { openAuthBlob, openVaultKeyBlob, importDataKey } from './crypto.js';
import { GH } from './gh.js';

// Небольшая задержка после неудачных попыток: мешает перебору вручную на этой странице
let fails = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function unlock(password) {
  if (fails > 2) await sleep(Math.min(30000, 1000 * 2 ** (fails - 2)));
  const r = await fetch(`data/auth.json?t=${Date.now()}`, { cache: 'no-store' });
  if (r.status === 404) throw new Error('NOT_SETUP');
  if (!r.ok) throw new Error(`Не удалось загрузить data/auth.json (HTTP ${r.status}).`);
  const blob = await r.json();
  let s;
  try { s = await openAuthBlob(blob, password); } catch (e) { if (e.message === 'BAD_PASSWORD') fails++; throw e; }
  fails = 0;
  const gh = new GH(s);
  await gh.checkRepo();
  return { s, gh };
}

// Ключ личных дел: читаем свежую версию через API (не через кэш Pages)
export async function unlockVault(gh, password) {
  if (fails > 2) await sleep(Math.min(30000, 1000 * 2 ** (fails - 2)));
  const { data } = await gh.getJSON('vault/key.json');
  if (!data) throw new Error('Пароль личных дел ещё не задан: откройте setup.html.');
  let dk;
  try { dk = await openVaultKeyBlob(data, password); } catch (e) { if (e.message === 'BAD_VAULT_PASSWORD') fails++; throw e; }
  fails = 0;
  return { dk, key: await importDataKey(dk) };
}

export function wipe(s) {
  if (!s) return;
  if (s.dk) s.dk.fill(0);
  s.token = '';
}

export function idleLogout(minutes, onLogout) {
  let t;
  const reset = () => { clearTimeout(t); t = setTimeout(onLogout, minutes * 60000); };
  for (const e of ['pointerdown', 'keydown', 'scroll', 'touchstart']) addEventListener(e, reset, { passive: true });
  reset();
}

export function explain(e) {
  const m = e?.message || String(e);
  if (m === 'BAD_PASSWORD') return 'Неверный пароль редактора.';
  if (m === 'BAD_VAULT_PASSWORD') return 'Неверный пароль личных дел.';
  if (m === 'NOT_SETUP') return 'Доступ ещё не настроен: откройте страницу setup.html.';
  if (e instanceof TypeError) return 'Нет связи с сервером. Проверьте интернет.';
  return m;
}

// fields: [{id, label}] — одно или два поля пароля
export function loginView({ title, note, fields = [{ id: 'pw', label: 'Пароль' }], onUnlock }) {
  const inputs = fields.map((f) => h('input', { type: 'password', autocomplete: 'off', required: true, id: f.id, spellcheck: 'false' }));
  const err = h('p', { class: 'form-err', role: 'alert' });
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Войти');
  const form = h('form', {
    class: 'card login',
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      btn.disabled = true; btn.textContent = 'Проверяю…';
      try {
        await onUnlock(...inputs.map((i) => i.value));
        for (const i of inputs) i.value = '';
      } catch (ex) {
        err.textContent = explain(ex);
        btn.disabled = false; btn.textContent = 'Войти';
        inputs[ex?.message === 'BAD_VAULT_PASSWORD' ? inputs.length - 1 : 0].select();
      }
    },
  },
  h('h1', null, title),
  note ? h('p', { class: 'muted' }, note) : null,
  fields.map((f, i) => [h('label', { class: 'field', for: f.id }, f.label), inputs[i]]),
  h('div', { class: 'row' }, btn),
  err);
  setTimeout(() => inputs[0].focus(), 0);
  return form;
}
