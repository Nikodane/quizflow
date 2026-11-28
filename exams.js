import { locale, t, formatDate } from './i18n.js?v=af5941391dc6dca58570';
import { el, words } from './ui.js?v=af5941391dc6dca58570';

const almaty = new Intl.DateTimeFormat('en', {
  timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit'
});
export function daysUntil(date, now = new Date()) {
  const parts = Object.fromEntries(almaty.formatToParts(now).map(p => [p.type, p.value]));
  const midnight = value => Date.parse(value + 'T00:00:00Z');
  return (midnight(date) - midnight([parts.year, parts.month, parts.day].join('-'))) / 86400000;
}
export function examStatus(days) {
  if (days < 0) return 'past';
  if (!days) return 'today';
  if (days <= 3) return 'urgent';
  if (days <= 7) return 'soon';
  return days <= 14 ? 'prepare' : 'later';
}
export function dateOrder(entry, now) {
  const date = entry['exam-date'];
  if (!date) return Infinity;
  const days = daysUntil(date, now);
  // All future dates within YYYY-MM-DD precede past exams.
  return days < 0 ? 4_000_000 - days : days;
}
function countdown(days) {
  return days > 0 ? (locale === 'kk' ? days + ' күн қалды' : words(days, 'день', 'дня', 'дней') + ' до экзамена') : t(examStatus(days));
}
export function examCountdown(entry) {
  const date = entry['exam-date'];
  return date ? el('div', 'exam-info', countdown(daysUntil(date))) : null;
}
export function examInfo(entry) {
  const date = entry['exam-date'];
  if (!date) return null;
  const days = daysUntil(date);
  const time = el('time', '', formatDate(date));
  time.dateTime = date;
  const label = days > 0 ? countdown(days) : '';
  return el('div', 'exam-info', el('span', '', t('exam') + ' · ', time),
    el('span', '', [t(examStatus(days)), label].filter(Boolean).join(' · ')));
}
export function groupsOf(entries, language) {
  const groups = new Map();
  for (const entry of entries) {
    const key = entry['translation-group'] ? 'group:' + entry['translation-group'] : entry.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  return [...groups.values()].map(versions => ({
    versions, display: versions.find(e => e.language.split('-')[0] === language) ?? versions[0]
  }));
}
export function recommend(entries, getProgress, now = new Date()) {
  function rank(entry) {
    const days = entry['exam-date'] ? daysUntil(entry['exam-date'], now) : -1;
    const p = getProgress(entry);
    return [days >= 0 ? 0 : 1, days >= 0 ? days : 0, p?.state === 'active' ? 0 : p?.state === 'finished' ? 2 : 1,
      p?.score ?? Infinity, entry.featured ? 0 : 1];
  }
  return entries.map(entry => ({ entry, rank: rank(entry) })).sort((a,b) => {
    for (let i = 0; i < a.rank.length; i++) if (a.rank[i] !== b.rank[i]) return a.rank[i] - b.rank[i];
    return 0;
  })[0]?.entry;
}
