import { el, icon, button, link, words, questionCount, modal, choiceButtons, modes } from './ui.js';
import { answered, clock, selected, setAnswer, visit, grade, result } from './model.js';
import { saveAttempt } from './store.js';

function breadcrumb() {
  return link('#/library', 'return-link', icon('back', 17), 'В библиотеку');
}
function testTitle(entry) {
  const h = el('h1', '', entry.title);
  h.lang = entry.language;
  return h;
}

export function play(main, entry, quiz, a, onFinish) {
  const byId = new Map(quiz.questions.map(q => [q.id, q]));
  let start = document.hidden ? null : performance.now();
  let observer;
  let trackingFrame = 0;
  let intentional = null;
  const buttons = new Map();
  const cards = new Map();
  const timer = el('span', 'timer');
  const modeSwitch = choiceButtons(modes, a.mode, changeMode, 'Режим прохождения');
  const title = testTitle(entry);
  const bar = el('progress');
  bar.max = a.order.length;
  bar.setAttribute('aria-label', 'Отвечено вопросов');
  const progressText = el('strong');
  const indicator = el('div', 'attempt-progress', el('div', 'progress-line',
    el('span', '', 'Отвечено ', progressText), el('span', 'inline-icon', icon('clock', 16), timer)), bar);
  const counter = el('span', 'current-count');
  const numbers = el('div', 'numbers');
  numbers.setAttribute('role', 'group');
  numbers.setAttribute('aria-label', 'Переход к вопросу');
  a.order.forEach((id, index) => {
    const pick = button('number', () => {
      if (!wide.matches) nav.open = false;
      go(index, true);
    }, String(index + 1));
    buttons.set(id, pick);
    numbers.append(pick);
  });
  const legend = el('div', 'legend',
    el('span', '', el('i', 'key answered-key'), 'Отвечен'),
    el('span', '', el('i', 'key skipped-key'), 'Пропущен'));
  const wide = matchMedia('(min-width: 680px)');
  const nav = el('details', 'navigator', el('summary', '', icon('library', 17), 'Навигатор', icon('down', 15)), numbers, legend);
  const adjustNav = () => { nav.open = wide.matches; };
  adjustNav();
  wide.addEventListener('change', adjustNav);
  const body = el('div', 'question-list');
  const prev = button('btn secondary', () => go(a.current - 1, true), icon('back', 16), 'Назад');
  const next = button('btn primary', () => go(a.current + 1, true), 'Далее', icon('arrow', 16));
  const end = button('btn primary', confirmFinish, icon('flag', 17), 'Завершить');
  const footer = el('div', 'player-footer', prev, next, end);
  const quickEnd = button('quiet-button', confirmFinish, icon('flag', 16), 'Завершить тест');
  const column = el('div', 'question-column', el('div', 'question-toolbar', counter, modeSwitch), body, footer);
  const workspace = main.parentElement;
  const phone = matchMedia('(max-width: 679px)');
  function placeFooter() {
    const docked = phone.matches && a.mode === 'focus';
    workspace.classList.toggle('docked', docked);
    const parent = docked ? workspace : column;
    if (footer.parentElement !== parent) parent.append(footer);
  }
  phone.addEventListener('change', placeFooter);
  main.replaceChildren(breadcrumb(), el('div', 'test-intro', el('div', '', el('span', 'subject-label',
    a.practice ? 'Повторение ошибок' : entry.subject), title), quickEnd), indicator,
    el('div', 'player-layout', nav, column));

  function elapsed() { return a.elapsed + (start === null ? 0 : performance.now() - start); }
  function persist() {
    a.elapsed = elapsed();
    if (start !== null) start = performance.now();
    saveAttempt(a);
  }
  function visibility() {
    if (document.hidden) { persist(); start = null; }
    else start = performance.now();
  }
  function tick() { timer.textContent = clock(elapsed()); }
  function refresh() {
    const done = answered(a);
    progressText.textContent = done + ' из ' + a.order.length;
    bar.value = done;
    counter.textContent = 'Вопрос ' + (a.current + 1) + ' из ' + a.order.length;
    a.order.forEach((id, i) => {
      const b = buttons.get(id);
      const has = selected(a, id).length > 0;
      const skipped = !has && a.visited.includes(id) && i !== a.current;
      b.className = 'number' + (has ? ' answered' : skipped ? ' skipped' : '');
      if (i === a.current) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.setAttribute('aria-label', `Вопрос ${i + 1}, ${has ? 'отвечен' : skipped ? 'пропущен' : 'без ответа'}`);
    });
    prev.hidden = next.hidden = a.mode === 'scroll';
    prev.disabled = a.current === 0;
    next.hidden ||= a.current === a.order.length - 1;
    end.hidden = a.mode === 'focus' && a.current < a.order.length - 1;
  }

  function questionCard(id, index) {
    const q = byId.get(id);
    const many = q.correct.length > 1;
    const field = el('fieldset', 'question');
    field.dataset.question = id;
    field.setAttribute('aria-labelledby', 'question-' + id);
    const heading = el('h2', 'question-text', q.text);
    heading.lang = entry.language;
    heading.id = 'question-' + id;
    heading.tabIndex = -1;
    const instruction = many ? 'Выберите все правильные варианты' : 'Выберите один вариант';
    const inputs = [];
    const clear = button('quiet-button clear-answer', () => {
      a.answers[id] = [];
      inputs.forEach(i => { i.checked = false; });
      clear.disabled = true;
      inputs[0].focus({ preventScroll: true });
      persist(); refresh();
    }, 'Снять выбор');
    clear.disabled = !selected(a, id).length;
    field.append(el('span', 'question-index', 'Вопрос ' + String(index + 1).padStart(2, '0')),
      heading, el('p', 'instruction', instruction));
    for (const opt of a.options[id]) {
      const input = el('input');
      input.type = many ? 'checkbox' : 'radio';
      input.name = 'answer-' + id;
      input.value = String(opt);
      input.checked = selected(a, id).includes(opt);
      inputs.push(input);
      input.addEventListener('change', () => {
        setAnswer(a, q, opt, input.checked);
        visit(a, index);
        clear.disabled = !selected(a, id).length;
        persist(); refresh();
      });
      const text = el('span', '', q.options[opt]);
      text.lang = entry.language;
      field.append(el('label', 'answer', input, text));
    }
    field.append(clear);
    cards.set(id, field);
    return field;
  }
  function cancelTracking() {
    observer?.disconnect();
    cancelAnimationFrame(trackingFrame);
    intentional = null;
  }
  function renderQuestions() {
    cancelTracking();
    cards.clear();
    const scroll = a.mode === 'scroll';
    placeFooter();
    body.replaceChildren(...(scroll ? a.order.map(questionCard) : [questionCard(a.order[a.current], a.current)]));
    for (const b of modeSwitch.children) b.setAttribute('aria-pressed', String(b.dataset.value === a.mode));
    if (scroll) {
      const visible = new Set();
      observer = new IntersectionObserver(entries => {
        for (const e of entries) { if (e.isIntersecting) visible.add(e.target); else visible.delete(e.target); }
        if (intentional) {
          if (visible.has(intentional)) intentional = null;
          return;
        }
        const nearTop = [...visible].sort((first, second) =>
          Math.abs(first.getBoundingClientRect().top - 80) - Math.abs(second.getBoundingClientRect().top - 80))[0];
        const idx = nearTop ? a.order.indexOf(nearTop.dataset.question) : -1;
        if (idx >= 0 && idx !== a.current) { visit(a, idx); persist(); refresh(); }
      }, { rootMargin: '0px 0px -35% 0px', threshold: [0, 0.5] });
      cards.forEach(card => observer.observe(card));
    }
    refresh();
  }
  function reveal(focus) {
    const card = cards.get(a.order[a.current]);
    if (!card) return;
    intentional = a.mode === 'scroll' ? card : null;
    card.scrollIntoView({ block: 'start', behavior: 'instant' });
    if (focus) card.querySelector('h2').focus({ preventScroll: true });
    // A short page may already be at its scroll limit.
    trackingFrame = requestAnimationFrame(() => requestAnimationFrame(() => { intentional = null; }));
  }
  function go(index, focus) {
    if (index < 0 || index >= a.order.length) return;
    visit(a, index); persist();
    if (a.mode === 'focus') renderQuestions(); else refresh();
    reveal(focus);
  }
  function changeMode(value) {
    if (value === a.mode) return;
    a.mode = value; persist(); renderQuestions();
    if (a.mode === 'scroll' && a.current > 0) reveal(false);
  }
  function finish() {
    a.finished = true; persist(); start = null;
    onFinish();
  }
  function confirmFinish() {
    const remaining = a.order.length - answered(a);
    if (!remaining) { finish(); return; }
    const cancel = button('btn secondary', () => d.close(), 'Вернуться к тесту');
    const submit = button('btn primary', () => { d.close(); finish(); }, 'Завершить');
    const d = modal('Завершить тест?', el('div', '', el('p', 'dialog-text',
      'Без ответа ' + words(remaining, 'вопрос', 'вопроса', 'вопросов') + '. Вы можете вернуться и дополнить ответы.'),
      el('div', 'dialog-actions', cancel, submit)));
    cancel.focus();
  }

  renderQuestions(); tick();
  if (a.mode === 'scroll' && a.current > 0) reveal(false);
  const interval = setInterval(tick, 500);
  const checkpoint = setInterval(() => { if (start !== null && !a.finished) persist(); }, 10000);
  window.addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', visibility);
  return (store = true) => {
    cancelTracking();
    clearInterval(interval); clearInterval(checkpoint);
    window.removeEventListener('pagehide', persist);
    document.removeEventListener('visibilitychange', visibility);
    wide.removeEventListener('change', adjustNav);
    phone.removeEventListener('change', placeFooter);
    workspace.classList.remove('docked');
    footer.remove();
    if (store && !a.finished) persist();
  };
}

export function results(main, entry, quiz, a, restart) {
  const totals = result(quiz, a);
  const ring = el('div', 'score-ring', el('strong', '', totals.percent + '%'));
  ring.style.setProperty('--score', totals.percent + '%');
  const rows = el('div', 'result-numbers');
  for (const [key, text] of [['right', 'Верных'], ['wrong', 'Неверных'], ['skipped', 'Пропущено']]) {
    rows.append(el('div', '', el('span', 'result-label', el('i', 'key ' + key), text), el('strong', '', String(totals[key]))));
  }
  rows.append(el('div', '', el('span', 'result-label', icon('clock', 16), 'Время'), el('strong', '', clock(a.elapsed))));
  const actions = el('div', 'result-actions', button('btn primary', () => restart(), icon('repeat', 17), 'Пройти заново'));
  if (totals.retry.length) actions.append(button('btn secondary', () => restart(totals.retry), icon('target', 17), 'Повторить ошибки'));
  const review = el('div', 'review-list');
  const byId = new Map(quiz.questions.map(q => [q.id, q]));
  let filter = totals.retry.length ? 'errors' : 'all';
  const controls = choiceButtons([['errors', 'Ошибки и пропуски', 'target'], ['all', 'Все ответы', 'list']], filter, value => {
    filter = value;
    for (const b of controls.children) b.setAttribute('aria-pressed', String(b.dataset.value === filter));
    draw();
  }, 'Фильтр разбора');
  function draw() {
    review.replaceChildren();
    a.order.forEach((id, i) => {
      const q = byId.get(id), status = grade(q, a);
      if (filter === 'errors' && status === 'right') return;
      const heading = el('h3', 'question-text', q.text);
      heading.lang = entry.language;
      const block = el('article', 'review-card', el('div', 'review-meta', 'Вопрос ' + (i + 1),
        el('span', 'review-status ' + status, { right: 'Верно', wrong: 'Неверно', skipped: 'Пропущен' }[status])), heading);
      const picked = selected(a, id);
      const yours = el('span', '', picked.length ? picked.map(n => q.options[n]).join(' · ') : 'Нет ответа');
      const correct = el('span', '', q.correct.map(n => q.options[n]).join(' · '));
      if (picked.length) yours.lang = entry.language;
      correct.lang = entry.language;
      block.append(el('p', '', el('strong', '', 'Ваш ответ'), yours),
        el('p', 'correct-line', el('strong', '', 'Правильный ответ'), correct));
      review.append(block);
    });
    if (!review.children.length) review.append(el('p', 'review-card', 'Все ответы верны.'));
  }
  main.replaceChildren(breadcrumb(), el('div', 'page-intro', el('span', 'subject-label', a.practice ? 'Результат повторения' : 'Результат теста'), testTitle(entry)),
    el('section', 'result-panel', el('div', 'score-block', ring, el('h2', '', 'Правильных ответов'),
      el('span', '', questionCount(a.order.length))), el('div', 'result-detail', rows, actions)),
    el('section', 'review', el('div', 'review-head', el('h2', '', 'Разбор ответов'), controls), review));
  draw();
}
