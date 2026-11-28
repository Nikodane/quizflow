import { locale, t, ratio, quizTitle, titleLanguage } from './i18n.js?v=af5941391dc6dca58570';
import { el, icon, button, link, words, questionCount, subjectBadge, emptyState } from './ui.js?v=af5941391dc6dca58570';
import { favorites, progress, save } from './store.js?v=af5941391dc6dca58570';

import { groupsOf, examCountdown, recommend, dateOrder } from './exams.js?v=af5941391dc6dca58570';

const standardDescriptions = new Set(['Емтиханға дайындық', 'Подготовка к экзамену', 'Подготовка к экзамену по дисциплине']);
function description(entry, cls) {
  const value = entry.description?.trim();
  if (!value || standardDescriptions.has(value)) return null;
  const node = el('p', cls, value);
  node.lang = entry.language;
  return node;
}
const testWords = n => locale === 'kk' ? n + ' тест' : words(n, 'тест', 'теста', 'тестов');
const routeTo = (entry, state) => '#/' + (state === 'finished' ? 'results/' : 'test/') + entry.id;
const actionText = state => ({ active: t('continue'), finished: t('result'), updated: t('open') })[state] ?? t('start');
const statusText = p => !p ? t('notStarted') : p.state === 'updated' ? t('updated') : p.state === 'finished' ?
  (p.practice ? t('practiceDone') : t('finished')) : (locale === 'kk' ? ratio(p.done, p.total) + ' жауап берілді' : ratio(p.done, p.total) + ' отвечено');

function card(entry, stars, onToggle, display, picker) {
  const p = progress(entry);
  const name = quizTitle(display);
  const star = button('icon-button bookmark', () => onToggle(entry, star, name));
  paintStar(star, stars.has(entry.id), name);
  const title = el('h3', '', link(routeTo(entry, p?.state), 'title-link', name));
  const desc = description(display, 'card-desc');
  title.lang = titleLanguage(display);
  const state = el('span', 'card-state ' + (p?.state ?? ''), el('i', 'status-dot'), statusText(p));
  return el('article', 'quiz-card',
    el('div', 'card-top', subjectBadge(display.subject), star),
    title, desc, examCountdown(entry), picker,
    el('div', 'card-meta', el('span', 'inline-icon', icon('stack', 15), questionCount(entry.count)), state),
    el('div', 'card-foot', link(routeTo(entry, p?.state), 'card-action', actionText(p?.state), icon('arrow', 16))));
}

function paintStar(node, saved, title) {
  node.replaceChildren(icon(saved ? 'saved' : 'bookmark', 19));
  node.setAttribute('aria-pressed', String(saved));
  node.setAttribute('aria-label', (saved ? t('unstar') : t('star')) + ' — ' + title);
  node.title = saved ? t('unstar') : t('star');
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

function featured(entry, display = entry) {
  const p = progress(entry);
  const title = el('h2', '', quizTitle(display));
  const desc = description(display, 'feature-desc');
  title.lang = titleLanguage(display);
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
        el('span', 'code-name', entry.filename ?? t('example'))), code));
  } else {
    preview.append(el('div', 'code-window feature-subject', subjectBadge(entry.subject),
      el('span', '', questionCount(entry.count))));
  }
  return el('section', 'featured', el('div', 'featured-copy',
    el('span', 'feature-label', icon('star', 15), t('recommend')), title, desc, examCountdown(entry),
    el('div', 'feature-actions', link(routeTo(entry, p?.state), 'btn hero-btn',
      icon(p?.state === 'finished' ? 'chart' : 'play', 16), action === t('start') ? t('startTest') : action),
    el('span', 'feature-count', icon('stack', 16), questionCount(entry.count)))), preview);
}

export function renderLibrary(main, catalog, page, query, announce) {
  const starred = favorites();
  const library = page === 'library';
  const fav = page === 'favorites';
  let search = query.get('q') ?? '';
  let subject = query.get('subject') ?? '';
  const name = library ? t('libraryTitle') : fav ? t('favorites') : t('progress');
  const sub = library ? null : fav ? t('favSub') :
    t('progressSub');
  main.replaceChildren(el('div', 'page-intro', el('h1', '', name), sub && el('p', '', sub)));
  const source = () => library ? catalog : fav ? catalog.filter(e => starred.has(e.id)) :
    catalog.filter(e => progress(e)).sort((a, b) => (progress(b).updated ?? 0) - (progress(a).updated ?? 0));
  if (!catalog.length || !source().length) {
    main.append(emptyState(library ? 'book' : fav ? 'bookmark' : 'chart',
      library ? t('emptyLibrary') : fav ? t('emptyFav') : t('emptyProgress'),
      library ? t('emptyLibraryHint') :
        fav ? t('emptyFavHint') : t('emptyProgressHint'),
      library ? null : link('#/library', 'btn primary', t('toLibrary'), icon('arrow', 16))));
    return;
  }
  const choices = new Map();
  const preferred = recommend(catalog, progress);
  if (library) {
    const group = groupsOf(catalog, locale).find(g => g.versions.includes(preferred));
    const target = progress(preferred) ? preferred : group.display;
    main.append(featured(target, group.display));
  }
  const section = el('section', 'catalog');
  const count = el('span', 'count');
  const input = el('input');
  input.type = 'search';
  input.name = 'q';
  input.autocomplete = 'off';
  input.placeholder = t('find');
  input.setAttribute('aria-label', t('search'));
  input.value = search;
  const shortcut = el('kbd', '', '/');
  shortcut.setAttribute('aria-hidden', 'true');
  const searchBox = el('label', 'searchbox', icon('search', 17), input, shortcut);
  const label = library ? t('catalog') : fav ? t('savedTests') : t('attempts');
  section.append(el('div', 'catalog-head', el('div', 'heading-count', el('h2', '', label), count), searchBox));
  const subjects = [...new Set(source().map(e => e.subject))];
  if (!subjects.includes(subject)) subject = '';
  const filters = el('div', 'filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', t('filterSubject'));
  const grid = el('div', 'card-grid');
  const info = el('span', 'sr-only');
  info.setAttribute('role', 'status');
  let byDate = query.get('sort') !== 'catalog';
  if (library && groupsOf(catalog, locale).length > 1 && catalog.some(e => e['exam-date'])) {
    const sort = el('select', 'sort-control');
    sort.setAttribute('aria-label', t('sort'));
    for (const [value, label] of [['date', t('byDate')], ['catalog', t('byCatalog')]]) {
      const option = el('option', '', label); option.value = value; sort.append(option);
    }
    sort.value = byDate ? 'date' : 'catalog';
    sort.onchange = () => { byDate = sort.value === 'date'; syncUrl(); draw(); };
    section.append(sort);
  }
  section.append(filters, grid, info);
  main.append(section);

  function syncUrl() {
    const searchParams = new URLSearchParams();
    if (!byDate) searchParams.set('sort', 'catalog');
    if (search) searchParams.set('q', search);
    if (subject) searchParams.set('subject', subject);
    const params = searchParams.toString();
    history.replaceState(null, '', '#/' + page + (params ? '?' + params : ''));
  }
  function onToggle(entry, trigger, name) {
    const current = favorites();
    const adding = !current.has(entry.id);
    if (adding) current.add(entry.id); else current.delete(entry.id);
    save('favorites', [...current]);
    starred.clear();
    for (const id of current) starred.add(id);
    paintStar(trigger, adding, name);
    announce(adding ? t('added') : t('removed'));
    if (fav) {
      if (!source().length) renderLibrary(main, catalog, page, new URLSearchParams(), announce);
      else draw();
      (main.querySelector('.bookmark, .empty-state a') ?? main).focus({ preventScroll: true });
    }
  }
  function draw() {
    const needle = search.trim().toLocaleLowerCase();
    const shown = groupsOf(source(), locale).filter(g => g.versions.some(e => (!subject || e.subject === subject) &&
      [e.title, e['title-kk'], e['title-ru'], e.subject, e.description].some(s => s?.toLocaleLowerCase().includes(needle))));
    if (byDate && library) {
      const now = new Date();
      shown.sort((a,b) => dateOrder(a.display, now) - dateOrder(b.display, now));
    }
    count.textContent = String(shown.length);
    info.textContent = t('catalog') + ' · ' + testWords(shown.length);
    grid.replaceChildren(...shown.map(({display, versions}) => {
      const entry = versions.find(v => v.id === choices.get(display.id)) ?? display;
      let picker;
      if (versions.length > 1) {
        picker = el('select', 'version-control');
        picker.setAttribute('aria-label', t('questionLang'));
        const names = new Intl.DisplayNames([locale], {type: 'language'});
        for (const v of versions) {
          const name = { kk: 'Қазақша', ru: 'Русский', en: 'English' }[v.language] ?? names.of(v.language);
          const option = el('option', '', name); option.value = v.id; picker.append(option);
        }
        picker.value = entry.id;
        picker.onchange = () => { choices.set(display.id, picker.value); draw(); grid.querySelectorAll('.version-control').forEach(s => { if (s.value === choices.get(display.id)) s.focus(); }); };
      }
      return card(entry, starred, onToggle, display, picker);
    }));
    if (!shown.length) grid.append(emptyState('search', t('nothing'), t('nothingHint'),
      button('btn secondary', () => { input.value = search = subject = ''; controls(); syncUrl(); draw(); input.focus(); }, t('reset'))));
  }
  function controls() {
    filters.replaceChildren();
    const pinned = subjects.slice(0, 3);
    for (const item of ['', ...pinned]) {
      const pick = button('chip', () => {
        subject = item; syncUrl(); controls(); draw();
        [...filters.querySelectorAll('button')].find(b => b.getAttribute('aria-pressed') === 'true')?.focus({ preventScroll: true });
      }, item || t('subjects'));
      pick.setAttribute('aria-pressed', String(item === subject));
      filters.append(pick);
    }
    if (subjects.length > 3) {
      const select = el('select');
      select.name = 'subject';
      select.setAttribute('aria-label', t('moreSubjects'));
      const option = el('option', '', t('more'));
      option.value = '';
      select.append(option);
      for (const s of subjects.slice(3)) { const o = el('option', '', s); o.value = s; select.append(o); }
      const extra = subject && !pinned.includes(subject);
      select.value = extra ? subject : '';
      const other = el('label', 'more-chip' + (extra ? ' active' : ''), el('span', '', extra ? subject : t('more')), icon('down', 13), select);
      select.addEventListener('change', () => { subject = select.value; syncUrl(); controls(); draw(); filters.querySelector('select').focus({ preventScroll: true }); });
      filters.append(other);
    }
  }
  input.addEventListener('input', () => { search = input.value; syncUrl(); draw(); });
  controls();
  draw();
}
