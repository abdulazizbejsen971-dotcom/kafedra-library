// Минимальный клиент GitHub Contents API.
import { toB64, fromB64 } from './crypto.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MESSAGES = {
  401: 'Токен недействителен или истёк. Создайте новый и обновите доступ через setup.html.',
  403: 'Доступ запрещён: у токена нет права записи (Contents: Read and write) или превышен лимит запросов.',
  404: 'Не найдено: проверьте имя репозитория и что токен выдан именно на него.',
  409: 'Конфликт версий. Повторите действие.',
  413: 'Файл слишком большой для GitHub API.',
  422: 'GitHub отклонил запрос.',
};

export class GHError extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
  static async from(r) {
    let m = '';
    try { m = (await r.json()).message || ''; } catch { /* нет тела */ }
    return new GHError(`${MESSAGES[r.status] || 'Ошибка GitHub.'} (HTTP ${r.status}${m ? `: ${m}` : ''})`, r.status);
  }
}

const jsonB64 = (obj) => toB64(new TextEncoder().encode(`${JSON.stringify(obj, null, 2)}\n`));

export class GH {
  constructor({ api, owner, repo, branch, token }) {
    this.api = String(api).replace(/\/$/, '');
    this.owner = owner; this.repo = repo; this.branch = branch || 'main'; this.token = token;
  }

  url(path) {
    return `${this.api}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  }
  ref() { return `?ref=${encodeURIComponent(this.branch)}`; }

  async req(method, url, { body, accept = 'application/vnd.github+json' } = {}) {
    const headers = { Authorization: `Bearer ${this.token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
    if (body) headers['Content-Type'] = 'application/json';
    return fetch(url, { method, cache: 'no-store', headers, body: body ? JSON.stringify(body) : undefined });
  }

  async checkRepo() {
    const r = await this.req('GET', `${this.api}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`);
    if (!r.ok) throw await GHError.from(r);
    const j = await r.json();
    if (j.permissions && j.permissions.push === false) throw new GHError('У этого аккаунта нет права записи в репозиторий.', 403);
    return j;
  }

  async meta(path) {
    const r = await this.req('GET', this.url(path) + this.ref());
    if (r.status === 404) return null;
    if (!r.ok) throw await GHError.from(r);
    const j = await r.json();
    if (Array.isArray(j)) throw new GHError(`${path} — это папка, а не файл.`, 400);
    return j;
  }

  async getRaw(path) {
    const r = await this.req('GET', this.url(path) + this.ref(), { accept: 'application/vnd.github.raw+json' });
    if (!r.ok) throw await GHError.from(r);
    return new Uint8Array(await r.arrayBuffer());
  }

  async getJSON(path) {
    const m = await this.meta(path);
    if (!m) return { data: null, sha: null };
    const bytes = m.content && m.encoding === 'base64' ? fromB64(m.content) : await this.getRaw(path);
    return { data: JSON.parse(new TextDecoder().decode(bytes)), sha: m.sha };
  }

  async put(path, b64, message, sha) {
    const body = { message, content: b64, branch: this.branch };
    if (sha) body.sha = sha;
    const r = await this.req('PUT', this.url(path), { body });
    if (!r.ok) throw await GHError.from(r);
    return r.json();
  }

  // Записать файл (создать или заменить) с повтором при конфликте версий
  async write(path, b64, message) {
    for (let a = 0; ; a++) {
      const m = await this.meta(path);
      try { return await this.put(path, b64, message, m?.sha); } catch (e) {
        if ((e.status === 409 || e.status === 422) && a < 3) { await sleep(800 * (a + 1)); continue; }
        throw e;
      }
    }
  }
  writeJSON(path, obj, message) { return this.write(path, jsonB64(obj), message); }

  // Прочитать JSON, изменить функцией fn, записать; повтор при конфликте
  async update(path, fn, message) {
    for (let a = 0; ; a++) {
      const { data, sha } = await this.getJSON(path);
      const next = await fn(data);
      try { return await this.put(path, jsonB64(next), message, sha); } catch (e) {
        if ((e.status === 409 || e.status === 422) && a < 3) { await sleep(800 * (a + 1)); continue; }
        throw e;
      }
    }
  }

  async del(path, message) {
    for (let a = 0; ; a++) {
      const m = await this.meta(path);
      if (!m) return;
      const r = await this.req('DELETE', this.url(path), { body: { message, sha: m.sha, branch: this.branch } });
      if (r.ok || r.status === 404) return;
      if ((r.status === 409 || r.status === 422) && a < 3) { await sleep(800 * (a + 1)); continue; }
      throw await GHError.from(r);
    }
  }
}
