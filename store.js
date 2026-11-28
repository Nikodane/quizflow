import { defaults } from './model.js?v=842bb1f1077cb69a581f';

const prefix = 'quizflow:1:' + new URL('.', document.baseURI).pathname + ':';
const memory = new Map();
let local;
try {
  local = window.localStorage;
  local.setItem(prefix + 'probe', '1');
  local.removeItem(prefix + 'probe');
} catch { local = null; }

function unavailable() {
  local = null;
  window.dispatchEvent(new Event('quizflow-storage'));
}

export const persistent = () => Boolean(local);
export function read(key, fallback = null) {
  if (local) {
    let raw;
    try { raw = local.getItem(prefix + key); }
    catch { unavailable(); }
    if (local) {
      if (raw === null) { memory.delete(key); return fallback; }
      try { memory.set(key, JSON.parse(raw)); }
      catch { memory.delete(key); return fallback; }
    }
  }
  return memory.get(key) ?? fallback;
}

export function save(key, value) {
  memory.set(key, value);
  if (local) {
    try { local.setItem(prefix + key, JSON.stringify(value)); }
    catch { unavailable(); }
  }
}

let scope = '';
export let profile = '';
export function selectProfile(name) {
  const first = read('first-profile');
  if (name && !first) save('first-profile', name);
  profile = name;
  scope = !first || first === name || !name ? '' : 'user:' + encodeURIComponent(name) + ':';
  save('profile', name);
}
const active = read('profile');
if (typeof active === 'string' && active) selectProfile(active);
export const attemptKey = id => scope + 'attempt:' + id;
export const loadAttempt = id => read(attemptKey(id));
export function saveAttempt(a) {
  a.updated = Date.now();
  if (a.finished && Number.isFinite(a.score)) save(scope + 'last-score:' + a.quiz, { revision: a.revision, score: a.score });
  save(attemptKey(a.quiz), a);
}
export const storageKey = event => event.key?.startsWith(prefix) ? event.key.slice(prefix.length) : null;

export function preferences() {
  const value = read('settings') ?? {};
  return {
    mode: value.mode === 'scroll' ? 'scroll' : defaults.mode,
    shuffleQuestions: value.shuffleQuestions === true,
    shuffleOptions: value.shuffleOptions === true
  };
}

export const saveFavorites = items => save(scope + 'favorites', items);
export function favorites() {
  const items = read(scope + 'favorites');
  return new Set(Array.isArray(items) ? items : []);
}

export function progress(entry) {
  const a = loadAttempt(entry.id);
  if (!a || a.quiz !== entry.id) return null;
  if (a.revision !== entry.revision) return { state: 'updated' };
  if (!Array.isArray(a.order) || !a.order.length || !a.answers || typeof a.answers !== 'object') return null;
  const done = Object.values(a.answers).filter(v => Array.isArray(v) && v.length).length;
  const last = read(scope + 'last-score:' + entry.id);
  const score = a.score ?? (last?.revision === entry.revision ? last.score : undefined);
  return { state: a.finished ? 'finished' : 'active', done, total: a.order.length, updated: a.updated, practice: a.practice, score };
}
