import { el, icon, button, link, words, questionCount, subjectBadge, emptyState } from './ui.js';
import { favorites, progress, save } from './store.js';

const testWords = n => words(n, 'тест', 'теста', 'тестов');
const routeTo = (entry, state) => '#/' + (state === 'finished' ? 'results/' : 'test/') + entry.id;
const actionText = state => ({ active: 'Продолжить', finished: 'Результат', updated: 'Открыть' })[state] ?? 'Начать';
const statusText = p => !p ? 'Не начат' : p.state === 'updated' ? 'Обновлён' : p.state === 'finished' ?
  (p.practice ? 'Повторение завершено' : 'Завершён') : `${p.done} из ${p.total} отвечено`;

function card(entry, stars, onToggle) {
  const p = progress(entry);
  const star = button('icon-button bookmark', () => onToggle(entry, star));
  paintStar(star, stars.has(entry.id), entry.title);
  const title = el('h3', '', link(routeTo(entry, p?.state), 'title-link', entry.title));
  const desc = el('p', 'card-desc', entry.description);
  title.lang = desc.lang = entry.language;
  const state = el('span', 'card-state ' + (p?.state ?? ''), el('i', 'status-dot'), statusText(p));
  return el('article', 'quiz-card',
    el('div', 'card-top', subjectBadge(entry.subject), star),
    el('span', 'subject-label', entry.subject), title, desc,
    el('div', 'card-meta', el('span', 'inline-icon', icon('stack', 15), questionCount(entry.count)), state),
    el('div', 'card-foot', link(routeTo(entry, p?.state), 'card-action', actionText(p?.state), icon('arrow', 16))));
}

function paintStar(node, saved, title) {
  node.replaceChildren(icon(saved ? 'saved' : 'bookmark', 19));
  node.setAttribute('aria-pressed', String(saved));
  node.setAttribute('aria-label', (saved ? 'Убрать из избранного' : 'В избранное') + ' — ' + title);
  node.title = saved ? 'Убрать из избранного' : 'В избранное';
}

function sampleLine(line) {
  const code = el('code');
  for (const token of line.split(/("[^"]*"|\b(?:def|return|print)\b)/g)) {
    if (!token) continue;
    const cls = token.startsWith('"') ? 'literal' : ['def', 'return'].includes(token) ? 'keyword' : token === 'print' ? 'function' : '';
    code.append(cls ? el('span', cls, token) : token);
  }
  return code;
}

function featured(entry) {
  const p = progress(entry);
  const title = el('h2', '', entry.title);
  const desc = el('p', 'feature-desc', entry.description);
  title.lang = desc.lang = entry.language;
  const action = actionText(p?.state);
  const preview = el('div', 'preview');
  if (entry.sample) {
    const lines = entry.sample.split('\n').slice(0, 5);
    const code = el('div', 'code-body');
    for (const [i, line] of lines.entries()) {
      const number = el('span', 'line-no', String(i + 1).padStart(2, '0'));
      number.setAttribute('aria-hidden', 'true');
      code.append(el('div', 'code-line', number, sampleLine(line)));
    }
    preview.append(el('div', 'code-window',
      el('div', 'code-bar', el('span', 'window-dots', el('i'), el('i'), el('i')),
        el('span', 'code-name', entry.filename ?? 'Пример')), code));
  } else {
    preview.append(el('div', 'code-window feature-subject', subjectBadge(entry.subject),
      el('strong', '', entry.subject), el('span', '', questionCount(entry.count))));
  }
  return el('section', 'featured', el('div', 'featured-copy',
    el('span', 'feature-label', icon('star', 15), 'Рекомендуем'), title, desc,
    el('div', 'feature-actions', link(routeTo(entry, p?.state), 'btn hero-btn',
      icon(p?.state === 'finished' ? 'chart' : 'play', 16), action === 'Начать' ? 'Начать тест' : action),
    el('span', 'feature-count', icon('stack', 16), questionCount(entry.count)))), preview);
}

export function renderLibrary(main, catalog, page, query, announce) {
  const starred = favorites();
  const library = page === 'library';
  const fav = page === 'favorites';
  let search = query.get('q') ?? '';
  let subject = query.get('subject') ?? '';
  const name = library ? 'Библиотека тестов' : fav ? 'Избранное' : 'Мой прогресс';
  const sub = library ? 'Выберите тему и проверьте свои знания.' : fav ? 'Тесты, которые вы сохранили для практики.' :
    'Последние попытки и результаты по каждому тесту.';
  main.replaceChildren(el('div', 'page-intro', el('h1', '', name), el('p', '', sub)));
  const source = () => library ? catalog : fav ? catalog.filter(e => starred.has(e.id)) :
    catalog.filter(e => progress(e)).sort((a, b) => (progress(b).updated ?? 0) - (progress(a).updated ?? 0));
  if (!catalog.length || !source().length) {
    main.append(emptyState(library ? 'book' : fav ? 'bookmark' : 'chart',
      library ? 'Библиотека пока пуста' : fav ? 'Пока нет избранных тестов' : 'Здесь появятся ваши попытки',
      library ? 'После добавления первого файла тест появится в каталоге.' :
        fav ? 'Нажмите закладку на карточке нужного теста.' : 'Начните любой тест в библиотеке.',
      library ? null : link('#/library', 'btn primary', 'В библиотеку', icon('arrow', 16))));
    return;
  }
  if (library) main.append(featured(catalog.find(e => e.featured) ?? catalog[0]));
  const section = el('section', 'catalog');
  const count = el('span', 'count');
  const input = el('input');
  input.type = 'search';
  input.name = 'q';
  input.autocomplete = 'off';
  input.placeholder = 'Найти тест…';
  input.setAttribute('aria-label', 'Поиск тестов');
  input.value = search;
  const shortcut = el('kbd', '', '/');
  shortcut.setAttribute('aria-hidden', 'true');
  const searchBox = el('label', 'searchbox', icon('search', 17), input, shortcut);
  const label = library ? 'Каталог тестов' : fav ? 'Сохранённые тесты' : 'Ваши попытки';
  section.append(el('div', 'catalog-head', el('div', 'heading-count', el('h2', '', label), count), searchBox));
  const subjects = [...new Set(source().map(e => e.subject))];
  if (!subjects.includes(subject)) subject = '';
  const filters = el('div', 'filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', 'Фильтр по предметам');
  const grid = el('div', 'card-grid');
  const info = el('span', 'sr-only');
  info.setAttribute('role', 'status');
  section.append(filters, grid, info);
  main.append(section);

  function syncUrl() {
    const searchParams = new URLSearchParams();
    if (search) searchParams.set('q', search);
    if (subject) searchParams.set('subject', subject);
    const params = searchParams.toString();
    history.replaceState(null, '', '#/' + page + (params ? '?' + params : ''));
  }
  function onToggle(entry, trigger) {
    const current = favorites();
    const adding = !current.has(entry.id);
    if (adding) current.add(entry.id); else current.delete(entry.id);
    save('favorites', [...current]);
    starred.clear();
    for (const id of current) starred.add(id);
    paintStar(trigger, adding, entry.title);
    announce(adding ? 'Тест добавлен в избранное' : 'Тест удалён из избранного');
    if (fav) {
      if (!source().length) renderLibrary(main, catalog, page, new URLSearchParams(), announce);
      else draw();
      (main.querySelector('.bookmark, .empty-state a') ?? main).focus({ preventScroll: true });
    }
  }
  function draw() {
    const needle = search.trim().toLocaleLowerCase();
    const shown = source().filter(e => (!subject || e.subject === subject) &&
      [e.title, e.subject, e.description].some(s => s.toLocaleLowerCase().includes(needle)));
    count.textContent = String(shown.length);
    info.textContent = 'В каталоге ' + testWords(shown.length);
    grid.replaceChildren(...shown.map(e => card(e, starred, onToggle)));
    if (!shown.length) grid.append(emptyState('search', 'Ничего не найдено', 'Попробуйте другой запрос или предмет.',
      button('btn secondary', () => { input.value = search = subject = ''; controls(); syncUrl(); draw(); input.focus(); }, 'Сбросить фильтры')));
  }
  function controls() {
    filters.replaceChildren();
    const pinned = subjects.slice(0, 3);
    for (const item of ['', ...pinned]) {
      const pick = button('chip', () => {
        subject = item; syncUrl(); controls(); draw();
        [...filters.querySelectorAll('button')].find(b => b.getAttribute('aria-pressed') === 'true')?.focus({ preventScroll: true });
      }, item || 'Все предметы');
      pick.setAttribute('aria-pressed', String(item === subject));
      filters.append(pick);
    }
    if (subjects.length > 3) {
      const select = el('select');
      select.name = 'subject';
      select.setAttribute('aria-label', 'Ещё предметы');
      const option = el('option', '', 'Ещё');
      option.value = '';
      select.append(option);
      for (const s of subjects.slice(3)) { const o = el('option', '', s); o.value = s; select.append(o); }
      const extra = subject && !pinned.includes(subject);
      select.value = extra ? subject : '';
      const other = el('label', 'more-chip' + (extra ? ' active' : ''), el('span', '', extra ? subject : 'Ещё'), icon('down', 13), select);
      select.addEventListener('change', () => { subject = select.value; syncUrl(); controls(); draw(); filters.querySelector('select').focus({ preventScroll: true }); });
      filters.append(other);
    }
  }
  input.addEventListener('input', () => { search = input.value; syncUrl(); draw(); });
  controls();
  draw();
}
