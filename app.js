import { setLocale, locale, t, ratio, quizTitle } from './i18n.js?v=842bb1f1077cb69a581f';
import { el, icon, link, button, emptyState, modal, choiceButtons, modes } from './ui.js?v=842bb1f1077cb69a581f';
import { newAttempt, validAttempt, result } from './model.js?v=842bb1f1077cb69a581f';
import { read, persistent, preferences, loadAttempt, saveAttempt, progress, save, storageKey, attemptKey, profile, selectProfile } from './store.js?v=842bb1f1077cb69a581f';
import { renderLibrary } from './library.js?v=842bb1f1077cb69a581f';

const main = document.querySelector('main');
const routes = () => [['library', t('library'), 'library'], ['favorites', t('favorites'), 'bookmark'], ['progress', t('progress'), 'chart']];
let catalog;
let lastQuiz;
let generation = 0;
let dispose;
let activeId;
let currentPage;
let fetchController;

function announce(text) { document.getElementById('announce').textContent = text; }
function deviceStatus() {
  const node = document.getElementById('device');
  node.hidden = persistent();
  node.textContent = t('storage');
  if (!persistent()) announce(t('storageHint'));
}
window.addEventListener('quizflow-storage', deviceStatus);
function applyLanguage(value) {
  setLocale(value);
  document.documentElement.lang = locale;
  document.querySelector('.skip').textContent = t('content');
  document.querySelector('.crumb span').textContent = t('workspace');
  document.getElementById('menu').setAttribute('aria-label', t('menu'));
  document.getElementById('sidebar').setAttribute('aria-label', t('side'));
  const toggle = document.getElementById('language');
  toggle.setAttribute('aria-label', t('intf'));
  for (const b of toggle.children) b.setAttribute('aria-pressed', String(b.lang === locale));
  document.querySelector('meta[name="description"]').content = 'juzqadam · ' + t('libraryTitle');
  deviceStatus();
}
applyLanguage(read('locale'));
document.getElementById('language').addEventListener('click', event => {
  const value = event.target.closest('button')?.lang;
  if (!value || value === locale) return;
  save('locale', value);
  applyLanguage(value);
  route(true, false);
});

function settings() {
  const prefs = preferences();
  let group;
  group = choiceButtons(modes, prefs.mode, mode => {
    prefs.mode = mode;
    for (const b of group.children) b.setAttribute('aria-pressed', String(b.dataset.value === mode));
  }, t('modeNew'));
  const controls = el('div', 'settings-content', el('h3', '', t('modeNew')), group);
  for (const [key, label] of [['shuffleQuestions', t('shuffleQ')], ['shuffleOptions', t('shuffleA')]]) {
    const input = el('input');
    input.type = 'checkbox'; input.name = key; input.checked = prefs[key];
    input.addEventListener('change', () => { prefs[key] = input.checked; });
    controls.append(el('label', 'switch-row', label, input));
  }
  controls.append(el('p', 'dialog-text', t('settingsHint')),
    button('btn primary', () => { save('settings', prefs); d.close(); announce(t('savedSettings')); }, t('save')));
  const d = modal(t('practiceSettings'), controls);
}

function navigation(inMenu = false) {
  const nav = el('nav', 'nav-links');
  nav.setAttribute('aria-label', t('nav'));
  for (const [id, label, glyph] of routes()) {
    const a = link('#/' + id, 'nav-item', icon(glyph, 20), label);
    if (currentPage === id || (id === 'library' && ['test', 'results'].includes(currentPage))) a.setAttribute('aria-current', 'page');
    if (inMenu) a.addEventListener('click', () => a.closest('dialog').close());
    nav.append(a);
  }
  return nav;
}
function settingsButton(mobile = false) {
  return button('nav-item settings-link', e => {
    if (mobile) e.currentTarget.closest('dialog').close();
    settings();
  }, icon('settings', 20), t('settings'));
}
function profileButton() {
  return button('nav-item profile-name', e => {
    e.currentTarget.closest('dialog')?.close();
    const input = el('input', 'searchbox');
    input.maxLength = 32;
    input.required = true;
    input.value = profile;
    input.setAttribute('aria-label', t('profileName'));
    const submit = el('button', 'btn primary', t('save'));
    const form = el('form', 'settings-content', input, submit);
    const dialog = modal(t('profileName'), form);
    input.focus();
    input.select();
    form.onsubmit = event => {
      event.preventDefault();
      const name = input.value.trim().normalize('NFC');
      if (!name) { input.focus(); return; }
      dispose?.(true); dispose = null;
      selectProfile(name);
      dialog.close();
      history.replaceState(null, '', '#/progress');
      route(false);
    };
  }, icon('device', 20), profile || t('profileName'));
}
function sidebar(mobile = false) {
  const logo = el('img'); logo.src = './mark.svg?v=842bb1f1077cb69a581f'; logo.alt = ''; logo.width = logo.height = 38;
  const brand = link('#/library', 'brand', logo, 'juzqadam');
  const foot = el('div', 'sidebar-foot');
  if (catalog?.length) {
    const done = catalog.filter(e => progress(e)?.state === 'finished').length;
    const meter = el('progress');
    meter.max = catalog.length; meter.value = done; meter.setAttribute('aria-label', t('completed'));
    foot.append(el('div', 'side-progress', el('div', 'side-title', icon('target', 18), t('practice')),
      el('div', 'side-value', ratio(done, catalog.length)),
      meter, el('span', 'side-caption', t('testsCompleted'))));
  }
  foot.append(profileButton(), settingsButton(mobile));
  if (mobile) return el('div', 'mobile-nav', navigation(true), foot);
  document.getElementById('sidebar').replaceChildren(brand, navigation(), foot);
}
document.getElementById('menu').addEventListener('click', () => {
  const brand = document.querySelector('.mobile-brand').cloneNode(true);
  const drawer = modal(brand, sidebar(true), { cls: 'menu-dialog' });
  brand.addEventListener('click', () => drawer.close());
});
document.querySelector('.skip').addEventListener('click', e => { e.preventDefault(); main.focus(); main.scrollIntoView(); });
document.addEventListener('keydown', e => {
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('dialog[open]') &&
      !e.target.closest('input, select, textarea, [contenteditable]')) {
    const input = main.querySelector('input[type=search]');
    if (input) { e.preventDefault(); if (input.closest("[hidden]")) main.querySelector("[aria-controls=catalog-search]").click(); input.focus(); }
  }
});

function heading(text, crumb = text) {
  document.title = text + ' · juzqadam';
  document.getElementById('crumb').textContent = crumb;
}
async function json(url, signal, cache = 'default') {
  const response = await fetch(url, { cache, signal });
  if (!response.ok) throw Object.assign(new Error('fetch'), { status: response.status });
  return response.json();
}
function validEntry(e) {
  return e && typeof e.id === 'string' && /^[a-z][a-z0-9-]*$/.test(e.id) &&
    typeof e.revision === 'string' && /^[a-f0-9]{20}$/.test(e.revision) &&
    (!e.asset || /^[a-f0-9]{20}$/.test(e.asset)) &&
    (e.description === undefined || typeof e.description === 'string') && e.url === `data/${e.id}.${e.asset ?? e.revision}.json` && Number.isInteger(e.count) && e.count > 0 &&
    ['title', 'subject', 'language'].every(k => typeof e[k] === 'string') &&
    ['title-kk', 'title-ru'].every(k => e[k] === undefined || typeof e[k] === 'string') &&
    (!e.sample || typeof e.sample === 'string');
}
function validQuiz(quiz, entry) {
  if (quiz?.id !== entry.id || quiz.revision !== entry.revision || !Array.isArray(quiz.questions) ||
      quiz.questions.length !== entry.count) return false;
  const ids = new Set();
  return quiz.questions.every(q => {
    if (!q || typeof q.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(q.id) || ids.has(q.id)) return false;
    ids.add(q.id);
    return typeof q.text === 'string' && Array.isArray(q.options) && q.options.length >= 2 &&
      q.options.every(o => typeof o === 'string') && Array.isArray(q.correct) && q.correct.length > 0 &&
      new Set(q.correct).size === q.correct.length && q.correct.every(i => Number.isInteger(i) && i >= 0 && i < q.options.length);
  });
}
function locationParts() {
  const hash = location.hash.slice(1).replace(/^\//, '');
  const pos = hash.indexOf('?');
  const [page = 'library', id, extra] = (pos === -1 ? hash : hash.slice(0, pos)).split('/');
  return { page: page || 'library', id, extra, query: new URLSearchParams(pos < 0 ? '' : hash.slice(pos + 1)) };
}
function openAttempt(entry, quiz, subset) {
  saveAttempt(newAttempt(quiz, preferences(), subset));
  const url = '#/test/' + entry.id;
  if (location.hash === url) route(); else location.hash = url;
}
function prepared(entry, quiz, page, player) {
  let a = loadAttempt(entry.id);
  if (a && !validAttempt(a, quiz)) {
    const updated = a.revision !== quiz.revision;
    main.replaceChildren(emptyState(updated ? 'repeat' : 'alert', updated ? t('updatedTitle') : t('restoreFail'),
      updated ? t('updatedHint') : t('damaged'),
      el('div', 'dialog-actions', link('#/library', 'btn secondary', t('toLibrary')),
        button('btn primary', () => openAttempt(entry, quiz), t('startOver')))));
    heading(updated ? t('updatedTitle') : t('recover'));
    return;
  }
  if (!a) { a = newAttempt(quiz, preferences()); saveAttempt(a); }
  currentPage = a.finished ? 'results' : 'test';
  if (currentPage !== page) history.replaceState(null, '', '#/' + currentPage + '/' + entry.id);
  if (a.finished) {
    if (!Number.isFinite(a.score)) {
      a.score = result(quiz, a).percent;
      saveAttempt(a);
    }
    heading(t('result') + ' — ' + quizTitle(entry), t('results'));
    player.results(main, entry, quiz, a, subset => openAttempt(entry, quiz, subset));
  } else {
    heading(quizTitle(entry), t('taking'));
    dispose = player.play(main, entry, quiz, a, () => { location.hash = '#/results/' + entry.id; });
  }
}

async function route(store = true, focus = true, refreshMissing = true) {
  const token = ++generation;
  dispose?.(store); dispose = null;
  fetchController?.abort();
  fetchController = new AbortController();
  const { signal } = fetchController;
  const { page, id, extra, query } = locationParts();
  activeId = id; currentPage = page;
  main.setAttribute('aria-busy', 'true');
  if (focus) { main.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  sidebar();
  try {
    if (!catalog) {
      main.replaceChildren(el('p', 'loading', t('loadLib')));
      const data = await json('./catalog.json', signal, 'no-store');
      if (generation !== token) return;
      if (!Array.isArray(data) || !data.every(validEntry) || new Set(data.map(e => e.id)).size !== data.length) throw new Error('catalog');
      catalog = data;
    }
    const entry = id ? catalog.find(e => e.id === id) : null;
    if (!id && !extra && routes().some(r => r[0] === page)) {
      const name = routes().find(r => r[0] === page)[1];
      heading(page === 'library' ? t('libraryTitle') : name, name);
      renderLibrary(main, catalog, page, query, announce);
    } else if (!extra && (page === 'test' || page === 'results') && entry) {
      main.replaceChildren(el('p', 'loading', t('loadQuiz')));
      const cached = lastQuiz?.id === entry.id && lastQuiz.revision === entry.revision;
      const [quiz, player] = await Promise.all([cached ? lastQuiz : json('./' + entry.url, signal), import('./player.js?v=842bb1f1077cb69a581f')]);
      if (generation !== token) return;
      if (!validQuiz(quiz, entry)) throw new Error('quiz');
      lastQuiz = quiz;
      prepared(entry, quiz, page, player);
    } else {
      heading(t('notFound'));
      main.replaceChildren(emptyState('search', t('notFound'), t('openLibrary'),
        link('#/library', 'btn primary', t('toLibrary'))));
    }
    sidebar();
  } catch (error) {
    if (token !== generation || error.name === 'AbortError') return;
    if (refreshMissing && catalog && id && [404, 410].includes(error.status)) {
      catalog = null;
      lastQuiz = null;
      return route(false, false, false);
    }
    heading(t('loadError'));
    main.replaceChildren(emptyState('alert', t(catalog && id ? 'loadTestError' : 'loadLibError'),
      t('network'),
      el('div', 'dialog-actions', id ? link('#/library', 'btn secondary', t('toLibrary')) : null,
        button('btn primary', () => { catalog = null; route(); }, icon('repeat', 16), t('retry')))));
  } finally {
    if (token === generation) main.removeAttribute('aria-busy');
  }
}
window.addEventListener('hashchange', () => route());
window.addEventListener('storage', e => {
  const key = storageKey(e);
  if (key === null && e.key !== null) return;
  if (e.key === null || (activeId && key === attemptKey(activeId))) route(false, false);
  else if (!activeId && !document.querySelector('dialog[open]') && (key?.endsWith('favorites') || key?.includes('attempt:'))) route(false, false);
});
route(true, false);
