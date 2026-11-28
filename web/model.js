export const defaults = { mode: 'focus', shuffleQuestions: false, shuffleOptions: false };

function arranged(values, shuffle) {
  const result = [...values];
  if (shuffle) {
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
  }
  return result;
}

export function newAttempt(quiz, settings, subset) {
  const questions = subset ? quiz.questions.filter(q => subset.includes(q.id)) : quiz.questions;
  const order = arranged(questions.map(q => q.id), settings.shuffleQuestions);
  const options = Object.fromEntries(questions.map(q => [q.id, arranged(q.options.keys(), settings.shuffleOptions)]));
  return {
    quiz: quiz.id, revision: quiz.revision, order, options, answers: {},
    mode: settings.mode, current: 0, visited: [order[0]], practice: Boolean(subset),
    elapsed: 0, finished: false, updated: Date.now()
  };
}

const unique = values => new Set(values).size === values.length;
const own = (obj, key) => Object.hasOwn(obj, key);
export const completions = a => a?.runs ?? Number(Boolean(a?.finished && !a.practice));
export const answered = a => Object.values(a.answers).filter(values => values.length).length;

export function validAttempt(a, quiz) {
  if (!a || a.quiz !== quiz.id || a.revision !== quiz.revision || !Array.isArray(a.order) ||
      !a.order.length || !unique(a.order) || !['focus', 'scroll'].includes(a.mode) ||
      !Number.isInteger(a.current) || a.current < 0 || a.current >= a.order.length ||
      !Number.isFinite(a.elapsed) || a.elapsed < 0 || typeof a.finished !== 'boolean' ||
      typeof a.practice !== 'boolean' || !Number.isFinite(a.updated) ||
      !Array.isArray(a.visited) || !a.visited.includes(a.order[a.current]) ||
      !a.answers || typeof a.answers !== 'object' || Array.isArray(a.answers) ||
      !a.options || typeof a.options !== 'object' || Array.isArray(a.options)) return false;
  const questions = new Map(quiz.questions.map(q => [q.id, q]));
  const ids = new Set(a.order);
  if ((!a.practice && ids.size !== questions.size) || a.visited.some(id => !ids.has(id)) ||
      Object.keys(a.answers).some(id => !ids.has(id))) return false;
  return a.order.every(id => {
    const q = questions.get(id);
    if (!q || !own(a.options, id)) return false;
    const order = a.options[id];
    const picks = own(a.answers, id) ? a.answers[id] : [];
    const valid = values => Array.isArray(values) && unique(values) &&
      values.every(i => Number.isInteger(i) && i >= 0 && i < q.options.length);
    return valid(order) && order.length === q.options.length && valid(picks) &&
      (q.correct.length > 1 || picks.length <= 1);
  });
}

export function selected(a, id) {
  return Object.hasOwn(a.answers, id) ? a.answers[id] : [];
}

export function setAnswer(a, q, option, checked) {
  if (a.finished || (a.instant && (!checked || selected(a, q.id).length >= q.correct.length))) return;
  if (q.correct.length === 1) a.answers[q.id] = checked ? [option] : [];
  else {
    const picks = new Set(selected(a, q.id));
    if (checked) picks.add(option);
    else picks.delete(option);
    a.answers[q.id] = [...picks];
  }
}

export function visit(a, index) {
  a.current = index;
  const id = a.order[index];
  if (!a.visited.includes(id)) a.visited.push(id);
}

export function grade(q, a) {
  const values = selected(a, q.id);
  if (!values.length) return 'skipped';
  return values.length === q.correct.length && q.correct.every(i => values.includes(i)) ? 'right' : 'wrong';
}

export function result(quiz, a) {
  const byId = new Map(quiz.questions.map(q => [q.id, q]));
  const totals = { right: 0, wrong: 0, skipped: 0, retry: [] };
  for (const id of a.order) {
    const status = grade(byId.get(id), a);
    totals[status]++;
    if (status !== 'right') totals.retry.push(id);
  }
  return { ...totals, percent: Math.round(totals.right * 100 / a.order.length) };
}

export function clock(ms) {
  const seconds = Math.floor(ms / 1000);
  const pad = n => String(n).padStart(2, '0');
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}` :
    `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}
