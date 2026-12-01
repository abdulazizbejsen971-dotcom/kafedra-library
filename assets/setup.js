// Настройка: токен -> data/auth.json (пароль редактора), ключ личных дел -> vault/key.json (свой пароль).
import './guard.js';
import { mount, $, h, toast, notice } from './common.js';
import { makeAuthBlob, makeVaultKeyBlob, randomBytes, passwordProblem, DEFAULT_API } from './crypto.js';
import { GH } from './gh.js';
import { explain } from './session.js';

const app = $('#app');

let guessOwner = '', guessRepo = '';
const m = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname);
if (m) { guessOwner = m[1]; guessRepo = location.pathname.split('/').filter(Boolean)[0] || `${m[1]}.github.io`; }
if (guessRepo.endsWith('.html')) guessRepo = `${guessOwner}.github.io`;

const field = (id, label, attrs = {}, hint) => {
  const el = h('input', { id, autocomplete: 'off', spellcheck: 'false', ...attrs });
  return { el, node: [h('label', { class: 'field', for: id }, label), el, hint ? h('small', { class: 'muted' }, hint) : null] };
};

const owner = field('s-owner', 'Логин GitHub', { value: guessOwner, required: true });
const repo = field('s-repo', 'Репозиторий', { value: guessRepo, required: true });
const branch = field('s-branch', 'Ветка', { value: 'main', required: true });
const token = field('s-token', 'Токен (fine-grained, начинается с github_pat_)', { type: 'password', required: true });
const pw1 = field('s-pw1', 'Пароль редактора (от 8 символов)', { type: 'password', required: true, autocomplete: 'new-password' }, 'Его вы будете вводить на паре. Лучше фраза из 3–4 слов через дефис.');
const pw2 = field('s-pw2', 'Повторите пароль редактора', { type: 'password', required: true, autocomplete: 'new-password' });
const vp1 = field('s-vp1', 'Пароль личных дел (другой!)', { type: 'password', autocomplete: 'new-password' }, 'Нужен при первой настройке. Вводите его только на своём устройстве. Восстановить нельзя.');
const vp2 = field('s-vp2', 'Повторите пароль личных дел', { type: 'password', autocomplete: 'new-password' });
const api = field('s-api', 'Адрес API', { value: DEFAULT_API });
const reset = h('input', { type: 'checkbox', id: 's-reset' });

const out = h('div');
const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Проверить и зашифровать');

mount(app,
  h('div', { class: 'page-head' }, h('h1', null, 'Настройка доступа'),
    h('p', { class: 'muted' }, 'Делается один раз на своём компьютере. Токен и ключ личных дел шифруются вашими паролями прямо в браузере. На GitHub попадают только шифротексты.')),
  h('form', { class: 'card form', onsubmit: run },
    owner.node, repo.node, branch.node, token.node, pw1.node, pw2.node,
    h('h2', null, 'Личные дела'), vp1.node, vp2.node,
    h('label', { class: 'check', for: 's-reset' }, reset, ' Задать пароль личных дел заново. Все старые личные дела станут недоступны.'),
    h('details', { class: 'adv' }, h('summary', null, 'Дополнительно'), api.node),
    h('div', { class: 'row' }, btn)),
  out,
);

async function run(e) {
  e.preventDefault();
  mount(out);
  const cfg = {
    owner: owner.el.value.trim(), repo: repo.el.value.trim(), branch: branch.el.value.trim() || 'main',
    api: (api.el.value.trim() || DEFAULT_API).replace(/\/$/, ''), token: token.el.value.trim(),
  };
  const fail = (msg) => { mount(out, notice(msg, 'err')); };
  if (!/^[A-Za-z0-9-]+$/.test(cfg.owner) || !/^[A-Za-z0-9._-]+$/.test(cfg.repo)) return fail('Проверьте логин и имя репозитория.');
  if (!/^https:\/\//.test(cfg.api) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(`${cfg.api}/`)) return fail('Адрес API должен начинаться с https://');
  // Пароль редактора выбирает владелец: слабый допускается, но с предупреждением
  if (pw1.el.value.length < 8) return fail('Пароль редактора должен быть не короче 8 символов.');
  if (pw1.el.value !== pw2.el.value) return fail('Пароли редактора не совпадают.');
  const weak = passwordProblem(pw1.el.value);

  btn.disabled = true; btn.textContent = 'Проверяю токен…';
  try {
    const gh = new GH(cfg);
    await gh.checkRepo();
    const hasVault = !!(await gh.getJSON('vault/key.json')).data;
    let vaultBlob = null;
    if (!hasVault || reset.checked) {
      if (!vp1.el.value) throw new Error('Задайте пароль личных дел.');
      const vp = passwordProblem(vp1.el.value);
      if (vp) throw new Error(`Пароль личных дел: ${vp}`);
      if (vp1.el.value !== vp2.el.value) throw new Error('Пароли личных дел не совпадают.');
      if (vp1.el.value === pw1.el.value) throw new Error('Пароль личных дел должен отличаться от пароля редактора.');
      btn.textContent = 'Шифрую…';
      const dk = randomBytes(32);
      vaultBlob = await makeVaultKeyBlob({ dk, password: vp1.el.value });
      dk.fill(0);
    }
    btn.textContent = 'Шифрую…';
    const authBlob = await makeAuthBlob({ ...cfg, password: pw1.el.value });
    for (const f of [token, pw1, pw2, vp1, vp2]) f.el.value = '';
    showResult(gh, authBlob, vaultBlob, hasVault && reset.checked, weak);
  } catch (ex) {
    fail(explain(ex));
  }
  btn.disabled = false; btn.textContent = 'Проверить и зашифровать';
}

function showResult(gh, authBlob, vaultBlob, wipeVault, weak) {
  const write = h('button', {
    class: 'btn primary', type: 'button',
    onclick: async () => {
      write.disabled = true; write.textContent = 'Записываю…';
      try {
        await gh.writeJSON('data/auth.json', authBlob, 'Настройка доступа к редактору');
        if (vaultBlob) {
          if (wipeVault) await gh.del('vault/index.json', 'Личные дела: сброс');
          await gh.writeJSON('vault/key.json', vaultBlob, 'Личные дела: ключ');
        }
        gh.token = '';
        mount(out, notice('Готово. Примерно через 1 минуту откройте admin.html и войдите. Эту вкладку можно закрыть.', 'ok'),
          h('div', { class: 'row' }, h('a', { class: 'btn primary', href: 'admin.html' }, 'Перейти в редактор')));
      } catch (ex) {
        write.disabled = false; write.textContent = 'Записать в репозиторий';
        toast(explain(ex), 'err', 9000);
      }
    },
  }, 'Записать в репозиторий');
  mount(out, h('div', { class: 'card form' },
    h('h2', null, 'Зашифрованный доступ готов'),
    weak ? notice(`Пароль редактора слабый: ${weak} Если его подберут, смогут менять и удалять материалы сайта (личные дела останутся закрыты). Сменить его можно в редакторе, вкладка «Пароль».`, 'warn') : null,
    vaultBlob ? h('p', null, 'Будет создан новый ключ личных дел.') : h('p', null, 'Пароль личных дел не меняется: ключ уже есть в репозитории.'),
    h('p', null, 'Нажмите «Записать в репозиторий».'),
    h('div', { class: 'row' }, write)));
}
