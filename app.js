import { el, icon, link, button, emptyState, modal, choiceButtons, modes } from './ui.js';
import { newAttempt, validAttempt } from './model.js';
import { persistent, preferences, loadAttempt, saveAttempt, progress, save, storageKey, attemptKey } from './store.js';
import { renderLibrary } from './library.js';

const main = document.querySelector('main');
const routes = [['library', 'Библиотека', 'library'], ['favorites', 'Избранное', 'bookmark'], ['progress', 'Мой прогресс', 'chart']];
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
  node.classList.toggle('warning', !persistent());
  node.replaceChildren(icon(persistent() ? 'device' : 'alert', 16),
    persistent() ? 'На этом устройстве' : 'Сохранение недоступно');
  node.title = persistent() ? 'Попытки сохраняются в этом браузере' : 'Ответы доступны до перезагрузки страницы';
  if (!persistent()) announce('Хранилище недоступно. Ответы сохраняются только до перезагрузки страницы.');
}
window.addEventListener('quizflow-storage', deviceStatus);
deviceStatus();

function settings() {
  const prefs = preferences();
  let group;
  group = choiceButtons(modes, prefs.mode, mode => {
    prefs.mode = mode;
    for (const b of group.children) b.setAttribute('aria-pressed', String(b.dataset.value === mode));
  }, 'Режим новых попыток');
  const controls = el('div', 'settings-content', el('h3', '', 'Режим новых попыток'), group);
  for (const [key, label] of [['shuffleQuestions', 'Перемешивать вопросы'], ['shuffleOptions', 'Перемешивать варианты']]) {
    const input = el('input');
    input.type = 'checkbox'; input.name = key; input.checked = prefs[key];
    input.addEventListener('change', () => { prefs[key] = input.checked; });
    controls.append(el('label', 'switch-row', label, input));
  }
  controls.append(el('p', 'dialog-text', 'Эти настройки применяются при начале или повторении теста.'),
    button('btn primary', () => { save('settings', prefs); d.close(); announce('Настройки сохранены'); }, 'Сохранить'));
  const d = modal('Настройки практики', controls);
}

function navigation(inMenu = false) {
  const nav = el('nav', 'nav-links');
  nav.setAttribute('aria-label', 'Основная навигация');
  for (const [id, label, glyph] of routes) {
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
  }, icon('settings', 20), 'Настройки');
}
function sidebar() {
  const logo = el('img'); logo.src = './mark.svg'; logo.alt = ''; logo.width = logo.height = 38;
  const brand = link('#/library', 'brand', logo, 'QuizFlow');
  const foot = el('div', 'sidebar-foot');
  if (catalog?.length) {
    const done = catalog.filter(e => progress(e)?.state === 'finished').length;
    const meter = el('progress');
    meter.max = catalog.length; meter.value = done; meter.setAttribute('aria-label', 'Завершено тестов');
    foot.append(el('div', 'side-progress', el('div', 'side-title', icon('target', 18), 'Ваша практика'),
      el('div', 'side-value', el('strong', '', String(done)), ' из ' + catalog.length),
      meter, el('span', 'side-caption', 'Тестов завершено')));
  }
  foot.append(settingsButton());
  document.getElementById('sidebar').replaceChildren(brand, navigation(), foot);
}
document.getElementById('menu').addEventListener('click', () => {
  modal('QuizFlow', el('div', 'mobile-nav', navigation(true), settingsButton(true)), { cls: 'menu-dialog' });
});
document.querySelector('.skip').addEventListener('click', e => { e.preventDefault(); main.focus(); main.scrollIntoView(); });
document.addEventListener('keydown', e => {
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('dialog[open]') &&
      !e.target.closest('input, select, textarea, [contenteditable]')) {
    const input = main.querySelector('input[type=search]');
    if (input) { e.preventDefault(); input.focus(); }
  }
});

function heading(text, crumb = text) {
  document.title = text + ' · QuizFlow';
  document.getElementById('crumb').textContent = crumb;
}
async function json(url, signal, cache = 'default') {
  const response = await fetch(url, { cache, signal });
  if (!response.ok) throw new Error('fetch');
  return response.json();
}
function validEntry(e) {
  return e && typeof e.id === 'string' && /^[a-z][a-z0-9-]*$/.test(e.id) &&
    typeof e.revision === 'string' && /^[a-f0-9]{20}$/.test(e.revision) &&
    e.url === `data/${e.id}.${e.revision}.json` && Number.isInteger(e.count) && e.count > 0 &&
    ['title', 'subject', 'description', 'language'].every(k => typeof e[k] === 'string') &&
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
    main.replaceChildren(emptyState(updated ? 'repeat' : 'alert', updated ? 'Тест обновлён' : 'Попытку не удалось восстановить',
      updated ? 'Содержание теста изменилось. Для этой версии нужна новая попытка.' : 'Сохранённые ответы повреждены. Начните новую попытку.',
      el('div', 'dialog-actions', link('#/library', 'btn secondary', 'В библиотеку'),
        button('btn primary', () => openAttempt(entry, quiz), 'Начать заново'))));
    heading(updated ? 'Тест обновлён' : 'Восстановление попытки');
    return;
  }
  if (!a) { a = newAttempt(quiz, preferences()); saveAttempt(a); }
  currentPage = a.finished ? 'results' : 'test';
  if (currentPage !== page) history.replaceState(null, '', '#/' + currentPage + '/' + entry.id);
  if (a.finished) {
    heading('Результат — ' + entry.title, 'Результаты');
    player.results(main, entry, quiz, a, subset => openAttempt(entry, quiz, subset));
  } else {
    heading(entry.title, 'Прохождение');
    dispose = player.play(main, entry, quiz, a, () => { location.hash = '#/results/' + entry.id; });
  }
}

async function route(store = true, focus = true) {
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
      main.replaceChildren(el('p', 'loading', 'Загружается библиотека…'));
      const data = await json('./catalog.json', signal, 'no-store');
      if (generation !== token) return;
      if (!Array.isArray(data) || !data.every(validEntry) || new Set(data.map(e => e.id)).size !== data.length) throw new Error('catalog');
      catalog = data;
    }
    const entry = id ? catalog.find(e => e.id === id) : null;
    if (!id && !extra && routes.some(r => r[0] === page)) {
      const name = routes.find(r => r[0] === page)[1];
      heading(page === 'library' ? 'Библиотека тестов' : name, name);
      renderLibrary(main, catalog, page, query, announce);
    } else if (!extra && (page === 'test' || page === 'results') && entry) {
      main.replaceChildren(el('p', 'loading', 'Загружается тест…'));
      const cached = lastQuiz?.id === entry.id && lastQuiz.revision === entry.revision;
      const [quiz, player] = await Promise.all([cached ? lastQuiz : json('./' + entry.url, signal), import('./player.js')]);
      if (generation !== token) return;
      if (!validQuiz(quiz, entry)) throw new Error('quiz');
      lastQuiz = quiz;
      prepared(entry, quiz, page, player);
    } else {
      heading('Страница не найдена');
      main.replaceChildren(emptyState('search', 'Страница не найдена', 'Откройте библиотеку и выберите доступный тест.',
        link('#/library', 'btn primary', 'В библиотеку')));
    }
    sidebar();
  } catch (error) {
    if (token !== generation || error.name === 'AbortError') return;
    heading('Ошибка загрузки');
    main.replaceChildren(emptyState('alert', 'Не удалось загрузить ' + (catalog && id ? 'тест' : 'библиотеку'),
      'Проверьте соединение и попробуйте ещё раз.',
      el('div', 'dialog-actions', id ? link('#/library', 'btn secondary', 'В библиотеку') : null,
        button('btn primary', () => { catalog = null; route(); }, icon('repeat', 16), 'Повторить'))));
  } finally {
    if (token === generation) main.removeAttribute('aria-busy');
  }
}
window.addEventListener('hashchange', () => route());
window.addEventListener('storage', e => {
  const key = storageKey(e);
  if (key === null && e.key !== null) return;
  if (e.key === null || (activeId && key === attemptKey(activeId))) route(false, false);
  else if (!activeId && !document.querySelector('dialog[open]') && (key === 'favorites' || key?.startsWith('attempt:'))) route(false, false);
});
route(true, false);
