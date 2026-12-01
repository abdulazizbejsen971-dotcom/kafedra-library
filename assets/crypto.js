// Шифрование: PBKDF2-SHA256 (600 000 итераций) -> AES-GCM-256.
// В data/auth.json лежит зашифрованный {token, dk}. dk — случайный ключ данных
// для личных дел; благодаря ему пароль можно менять без перешифровки всех файлов.

const enc = new TextEncoder();
const dec = new TextDecoder();
export const ITER = 600000;
export const DEFAULT_API = 'https://api.github.com';

export function toB64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
export function fromB64(b64) {
  const s = atob(String(b64).replace(/\s/g, ''));
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

export async function deriveKey(password, salt, iter = ITER) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}
export const importDataKey = (raw) => crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);

const gcm = (iv, aad) => (aad ? { name: 'AES-GCM', iv, additionalData: enc.encode(aad) } : { name: 'AES-GCM', iv });

// Формат: iv(12 байт) || шифротекст+тег
export async function encryptBytes(key, bytes, aad) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt(gcm(iv, aad), key, bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}
export async function decryptBytes(key, data, aad) {
  return new Uint8Array(await crypto.subtle.decrypt(gcm(data.subarray(0, 12), aad), key, data.subarray(12)));
}
export const encryptJSON = async (key, obj, aad) => toB64(await encryptBytes(key, enc.encode(JSON.stringify(obj)), aad));
export const decryptJSON = async (key, b64, aad) => JSON.parse(dec.decode(await decryptBytes(key, fromB64(b64), aad)));

// data/auth.json: токен GitHub, зашифрованный паролем редактора.
export async function makeAuthBlob({ owner, repo, branch, api, token, password }) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  const blob = {
    v: 2, owner, repo, branch: branch || 'main',
    kdf: { name: 'PBKDF2-SHA256', iter: ITER, salt: toB64(salt) },
    data: await encryptJSON(key, { token }, 'auth-v2'),
    updated: new Date().toISOString(),
  };
  if (api && api !== DEFAULT_API) blob.api = api;
  return blob;
}

export async function openAuthBlob(blob, password) {
  if (!blob || blob.v !== 2 || !blob.kdf || !blob.data) throw new Error('Файл data/auth.json повреждён или устарел. Откройте setup.html.');
  const key = await deriveKey(password, fromB64(blob.kdf.salt), clampIter(blob.kdf.iter));
  let p;
  try { p = await decryptJSON(key, blob.data, 'auth-v2'); } catch { throw new Error('BAD_PASSWORD'); }
  return { owner: blob.owner, repo: blob.repo, branch: blob.branch || 'main', api: blob.api || DEFAULT_API, token: p.token };
}

// vault/key.json: ключ личных дел (dk), зашифрованный ОТДЕЛЬНЫМ паролем личных дел.
// Даже если пароль редактора подсмотрят на чужом компьютере, личные дела не прочитать.
export async function makeVaultKeyBlob({ dk, password }) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return {
    v: 1, kdf: { name: 'PBKDF2-SHA256', iter: ITER, salt: toB64(salt) },
    data: await encryptJSON(key, { dk: toB64(dk) }, 'vault-key-v1'),
    updated: new Date().toISOString(),
  };
}
export async function openVaultKeyBlob(blob, password) {
  if (!blob || blob.v !== 1 || !blob.kdf || !blob.data) throw new Error('Файл vault/key.json повреждён.');
  const key = await deriveKey(password, fromB64(blob.kdf.salt), clampIter(blob.kdf.iter));
  try { return fromB64((await decryptJSON(key, blob.data, 'vault-key-v1')).dk); } catch { throw new Error('BAD_VAULT_PASSWORD'); }
}

// Не даём подменить число итераций на маленькое (ослабление) или огромное (зависание)
function clampIter(n) {
  const v = Number(n) || ITER;
  if (v < 100000 || v > 5000000) throw new Error('Недопустимые параметры шифрования в файле доступа.');
  return v;
}

// ---------- Проверка стойкости пароля ----------
const COMMON = ['password', 'qwerty', 'йцукен', 'пароль', 'admin', 'letmein', 'iloveyou', 'kafedra', 'кафедра', 'parol', 'qwertyuiop', 'asdfgh', 'zxcvbn', 'фывапр', 'ячсмит'];
const SEQ = ['0123456789', '9876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'];

export function passwordBits(pw) {
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[а-яё]/.test(pw)) pool += 33;
  if (/[А-ЯЁ]/.test(pw)) pool += 33;
  if (/[^a-zA-Z0-9а-яёА-ЯЁ]/.test(pw)) pool += 33;
  const uniq = new Set(pw).size;
  return Math.round(Math.min(pw.length, uniq * 1.5) * Math.log2(Math.max(pool, 2)));
}

export function passwordProblem(pw) {
  const low = pw.toLowerCase();
  if (pw.length < 12) return 'Пароль должен быть не короче 12 символов.';
  if (/^\d+$/.test(pw)) return 'Пароль не может состоять только из цифр.';
  if (/(.)\1{3,}/.test(pw)) return 'В пароле не должно быть 4 одинаковых символов подряд.';
  if (new Set(pw).size < 7) return 'Слишком мало разных символов в пароле.';
  for (const w of COMMON) if (low.includes(w)) return `Пароль содержит слишком частое слово «${w}».`;
  for (const s of SEQ) for (let i = 0; i + 6 <= s.length; i++) if (low.includes(s.slice(i, i + 6))) return 'Пароль содержит простую последовательность символов (как «123456» или «qwerty»).';
  if (passwordBits(pw) < 60) return 'Пароль слишком простой. Возьмите фразу из 3–4 слов через дефис, например «зелёный-танк-пьёт-чай-1945».';
  return '';
}
