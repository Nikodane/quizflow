import { locale, t } from './i18n.js?v=d779abd8b1a2709f4833';
const svgNS = 'http://www.w3.org/2000/svg';
export function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...children.filter(c => c !== null && c !== undefined));
  return node;
}
export function icon(name, size = 20) {
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(svgNS, 'use');
  use.setAttribute('href', './icons.svg?v=d779abd8b1a2709f4833#' + name);
  svg.append(use);
  return svg;
}
export function button(cls, action, ...children) {
  const b = el('button', cls, ...children);
  b.type = 'button';
  b.addEventListener('click', action);
  return b;
}
export function link(href, cls, ...children) {
  const a = el('a', cls, ...children);
  a.href = href;
  return a;
}
export function words(n, one, few, many) {
  const last = n % 10, end = n % 100;
  return `${n} ${end >= 11 && end <= 14 ? many : last === 1 ? one : last >= 2 && last <= 4 ? few : many}`;
}
export const questionCount = n => locale === 'kk' ? n + ' сұрақ' : words(n, 'вопрос', 'вопроса', 'вопросов');
export const themes = {
  'Информатика': ['code', 'blue'], 'Математика': ['math', 'purple'],
  'Английский язык': ['letters', 'green'], 'Физика': ['atom', 'amber'],
  'История': ['landmark', 'rose'], 'География': ['globe', 'teal']
};
export function subjectBadge(subject) {
  const [glyph, color] = Object.hasOwn(themes, subject) ? themes[subject] : ['book', 'blue'];
  return el('span', 'subject-icon ' + color, icon(glyph, 24));
}
export function emptyState(glyph, title, message, action) {
  return el('div', 'empty-state', el('span', 'empty-icon', icon(glyph, 30)), el('h2', '', title),
    el('p', '', message), action);
}
export async function closeDialog(d) {
  if (!d?.open || d.inert) return;
  if (d.matches('.menu-dialog') && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    d.inert = true;
    const slide = d.animate([{ transform: getComputedStyle(d).transform }, { transform: 'translateX(-100%)' }],
      { duration: 180, easing: 'ease-in', fill: 'forwards' });
    await slide.finished.catch(() => {});
  }
  d.close();
}
export function modal(title, content, opts = {}) {
  const previous = document.activeElement;
  const dialog = el('dialog', 'dialog ' + (opts.cls ?? ''));
  const heading = el('h2', '', title);
  heading.id = 'dialog-heading';
  dialog.setAttribute('aria-labelledby', heading.id);
  const close = button('icon-button', () => closeDialog(dialog), icon('x'));
  close.setAttribute('aria-label', t('close'));
  dialog.append(el('div', 'dialog-head', heading, close), content);
  document.body.append(dialog);
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog(dialog);
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (previous?.isConnected) previous.focus({ preventScroll: true });
  }, { once: true });
  if (dialog.matches('.menu-dialog')) dialog.oncancel = e => { e.preventDefault(); closeDialog(dialog); };
  dialog.showModal();
  return dialog;
}
export function choiceButtons(values, current, onPick, label) {
  const group = el('div', 'segmented');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  for (const [value, text, glyph] of values) {
    const b = button('', () => onPick(value), icon(glyph, 17), values === modes ? t(value === 'focus' ? 'modeFocus' : 'modeScroll') : text);
    b.dataset.value = value;
    b.setAttribute('aria-pressed', String(value === current));
    group.append(b);
  }
  return group;
}
export const modes = [['focus', 'Focus', 'focus'], ['scroll', 'Scroll', 'list']];
