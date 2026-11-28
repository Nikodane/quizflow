import { examInfo } from './exams.js?v=3fc7dd2017a7a6d18ad0';
import { locale, t, ratio, questionNumber, quizTitle, titleLanguage } from './i18n.js?v=3fc7dd2017a7a6d18ad0';
import { el, icon, button, link, words, questionCount, modal, choiceButtons, modes } from './ui.js?v=3fc7dd2017a7a6d18ad0';
import { answered, clock, selected, setAnswer, visit, grade, result, completions } from './model.js?v=3fc7dd2017a7a6d18ad0';
import { saveAttempt } from './store.js?v=3fc7dd2017a7a6d18ad0';

function breadcrumb() {
  return link('#/library', 'return-link', icon('back', 17), t('toLibrary'));
}
function testTitle(entry) {
  const h = el('h1', '', quizTitle(entry));
  h.lang = titleLanguage(entry);
  return h;
}

export function play(main, entry, quiz, a, onFinish) {
  const byId = new Map(quiz.questions.map(q => [q.id, q]));
  let start = document.hidden ? null : performance.now();
  let advance;
  let observer;
  let trackingFrame = 0;
  let intentional = null;
  const buttons = new Map();
  const cards = new Map();
  const timer = el('span', 'timer');
  const modeSwitch = choiceButtons(modes, a.mode, changeMode, t('mode'));
  const title = testTitle(entry);
  const checkMode = choiceButtons([['examMode', t('examMode'), 'flag'], ['instant', t('instant'), 'target']],
    a.instant ? 'instant' : 'examMode', value => {
      a.instant = value === 'instant';
      for (const b of checkMode.children) b.setAttribute('aria-pressed', String(b.dataset.value === value));
      persist(); renderQuestions();
    }, t('checking'));
  checkMode.classList.add('checking-mode');
  const bar = el('progress');
  bar.max = a.order.length;
  bar.setAttribute('aria-label', t('answeredCount'));
  const progressText = el('strong');
  const indicator = el('div', 'attempt-progress', el('div', 'progress-line',
    el('span', '', t('answeredLabel'), progressText), el('span', 'inline-icon', icon('clock', 16), timer)), bar);
  const counter = el('span', 'current-count');
  const numbers = el('div', 'numbers');
  numbers.setAttribute('role', 'group');
  numbers.setAttribute('aria-label', t('jump'));
  a.order.forEach((id, index) => {
    const pick = button('number', () => {
      if (!wide.matches) nav.open = false;
      go(index, true);
    }, String(index + 1));
    buttons.set(id, pick);
    numbers.append(pick);
  });
  const legend = el('div', 'legend',
    el('span', '', el('i', 'key answered-key'), t('answered')),
    el('span', '', el('i', 'key skipped-key'), t('skipped')));
  const wide = matchMedia('(min-width: 680px)');
  const nav = el('details', 'navigator', el('summary', '', icon('library', 17), t('navigator'), icon('down', 15)), numbers, legend);
  const adjustNav = () => { nav.open = wide.matches; };
  adjustNav();
  wide.addEventListener('change', adjustNav);
  const body = el('div', 'question-list');
  const prev = button('btn secondary', () => go(a.current - 1, true), icon('back', 16), t('back'));
  const next = button('btn primary', () => go(a.current + 1, true), t('next'), icon('arrow', 16));
  const end = button('btn secondary', confirmFinish, icon('flag', 17), t('finish'));
  const footer = el('div', 'player-footer', prev, end, next);
  const column = el('div', 'question-column', el('div', 'question-toolbar', counter, modeSwitch), body, footer);
  const workspace = main.parentElement;
  const phone = matchMedia('(max-width: 679px)');
  function placeFooter() {
    const docked = phone.matches;
    workspace.classList.toggle('docked', docked);
    footer.replaceChildren(...(a.mode === 'scroll' ? [end] : [prev, end, next]));
    const parent = docked ? workspace : column;
    if (footer.parentElement !== parent) parent.append(footer);
  }
  phone.addEventListener('change', placeFooter);
  main.replaceChildren(breadcrumb(), el('div', 'test-intro', el('div', '', el('span', 'subject-label',
    a.practice ? t('repeatErrors') : entry.subject), title, examInfo(entry), checkMode)), indicator,
    el('div', 'player-layout', nav, column));

  function elapsed() { return a.elapsed + (start === null ? 0 : performance.now() - start); }
  function persist() {
    a.elapsed = elapsed();
    if (start !== null) start = performance.now();
    saveAttempt(a);
  }
  function visibility() {
    if (document.hidden) { clearTimeout(advance); persist(); start = null; }
    else start = performance.now();
  }
  function tick() { timer.textContent = clock(elapsed()); }
  function refresh() {
    const done = answered(a);
    progressText.textContent = ratio(done, a.order.length);
    bar.value = done;
    counter.textContent = locale === 'kk' ? questionNumber(a.current + 1) + ' / ' + a.order.length : 'Вопрос ' + ratio(a.current + 1, a.order.length);
    a.order.forEach((id, i) => {
      const b = buttons.get(id);
      const has = selected(a, id).length > 0;
      const skipped = !has && a.visited.includes(id) && i !== a.current;
      b.className = 'number' + (has ? ' answered' : skipped ? ' skipped' : '');
      if (i === a.current) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.setAttribute('aria-label', questionNumber(i + 1) + ', ' + (locale === 'ru' ? (has ? 'отвечен' : skipped ? 'пропущен' : 'без ответа') : t(has ? 'answered' : skipped ? 'skipped' : 'noAnswer')));
    });
    prev.hidden = next.hidden = a.mode === 'scroll';
    prev.disabled = a.current === 0;
    next.disabled = a.current === a.order.length - 1;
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
    const instruction = many ? t('multi') : t('single');
    const inputs = [];
    const feedback = el('span', 'review-status');
    feedback.setAttribute('role', 'status');
    function check() {
      const status = grade(q, a);
      const picks = selected(a, id);
      const complete = picks.length >= q.correct.length;
      for (const input of inputs) input.disabled = Boolean(a.instant && (complete || input.checked));
      feedback.hidden = !a.instant || !complete;
      field.dataset.grade = feedback.hidden ? '' : status;
      feedback.className = 'review-status ' + status;
      feedback.textContent = feedback.hidden ? '' : t(status === 'right' ? 'correct' : 'incorrect');
    }
    const clear = button('quiet-button clear-answer', () => {
      clearTimeout(advance);
      a.answers[id] = [];
      inputs.forEach(i => { i.checked = false; });
      check(); clear.disabled = true;
      inputs[0].focus({ preventScroll: true });
      persist(); refresh();
    }, t('clear'));
    clear.disabled = !selected(a, id).length;
    clear.hidden = Boolean(a.instant);
    field.append(el('span', 'question-index', questionNumber(index + 1)),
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
        check(); visit(a, index);
        clear.disabled = !selected(a, id).length;
        persist(); refresh();
        clearTimeout(advance);
        if (a.mode === 'focus' && index + 1 < a.order.length && selected(a, id).length === q.correct.length) {
          advance = setTimeout(() => {
            if (!document.querySelector('dialog[open]')) go(index + 1, true);
          }, a.instant ? 1100 : 550);
        }
      });
      const text = el('span', '', q.options[opt]);
      text.lang = entry.language;
      field.append(el('label', 'answer', input, text));
    }
    check(); field.append(feedback, clear);
    cards.set(id, field);
    return field;
  }
  function cancelTracking() {
    clearTimeout(advance);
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
    if (a.finished) return;
    a.runs = completions(a) + Number(!a.practice);
    a.finished = true; a.score = result(quiz, a).percent; persist(); start = null;
    onFinish();
  }
  function confirmFinish() {
    clearTimeout(advance);
    const remaining = a.order.length - answered(a);
    if (!remaining) { finish(); return; }
    const cancel = button('btn secondary', () => d.close(), t('returnTest'));
    const submit = button('btn primary', () => { d.close(); finish(); }, t('finish'));
    const d = modal(t('finishConfirm'), el('div', '', el('p', 'dialog-text',
      locale === 'kk' ? remaining + ' сұрақ жауапсыз қалды. Тестке оралып, жауап бере аласыз.' : 'Без ответа ' + words(remaining, 'вопрос', 'вопроса', 'вопросов') + '. Вы можете вернуться и дополнить ответы.'),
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
  for (const [key, text] of [['right', t('right')], ['wrong', t('wrong')], ['skipped', t('missed')]]) {
    rows.append(el('div', '', el('span', 'result-label', el('i', 'key ' + key), text), el('strong', '', String(totals[key]))));
  }
  rows.append(el('div', '', el('span', 'result-label', icon('clock', 16), t('time')), el('strong', '', clock(a.elapsed))));
  rows.append(el('div', '', el('span', 'result-label', t('runs')), el('strong', '', String(completions(a)))));
  const actions = el('div', 'result-actions', button('btn primary', () => restart(), icon('repeat', 17), t('again')));
  if (totals.retry.length) actions.append(button('btn secondary', () => restart(totals.retry), icon('target', 17), t('retryErrors')));
  const review = el('div', 'review-list');
  const byId = new Map(quiz.questions.map(q => [q.id, q]));
  let filter = totals.retry.length ? 'errors' : 'all';
  const controls = choiceButtons([['errors', t('errors'), 'target'], ['all', t('allAnswers'), 'list']], filter, value => {
    filter = value;
    for (const b of controls.children) b.setAttribute('aria-pressed', String(b.dataset.value === filter));
    draw();
  }, t('reviewFilter'));
  function draw() {
    review.replaceChildren();
    a.order.forEach((id, i) => {
      const q = byId.get(id), status = grade(q, a);
      if (filter === 'errors' && status === 'right') return;
      const heading = el('h3', 'question-text', q.text);
      heading.lang = entry.language;
      const block = el('article', 'review-card', el('div', 'review-meta', questionNumber(i + 1),
        el('span', 'review-status ' + status, { right: t('correct'), wrong: t('incorrect'), skipped: t('skipped') }[status])), heading);
      const picked = selected(a, id);
      const yours = el('span', '', picked.length ? picked.map(n => q.options[n]).join(' · ') : t('noAnswer'));
      const correct = el('span', '', q.correct.map(n => q.options[n]).join(' · '));
      if (picked.length) yours.lang = entry.language;
      correct.lang = entry.language;
      block.append(el('p', '', el('strong', '', t('yourAnswer')), yours),
        el('p', 'correct-line', el('strong', '', t('correctAnswer')), correct));
      review.append(block);
    });
    if (!review.children.length) review.append(el('p', 'review-card', t('allCorrect')));
  }
  main.replaceChildren(breadcrumb(), el('div', 'page-intro', el('span', 'subject-label', a.practice ? t('practiceResult') : t('testResult')), testTitle(entry)),
    el('section', 'result-panel', el('div', 'score-block', ring, el('h2', '', t('correctCount')),
      el('span', '', questionCount(a.order.length))), el('div', 'result-detail', rows, actions)),
    el('section', 'review', el('div', 'review-head', el('h2', '', t('review')), controls), review));
  draw();
}
