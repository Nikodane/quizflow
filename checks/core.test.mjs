import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, rename, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseQuiz } from '../scripts/quiz.mjs';
import { build } from '../scripts/build.mjs';
import { daysUntil, examStatus, groupsOf, recommend } from '../web/exams.js';
import { defaults, newAttempt, validAttempt, selected, setAnswer, visit, result, clock } from '../web/model.js';

const header = '@title: Тест\n@subject: Пән\n@description: A small quiz\n@language: kk\n@version: 1\n';
const body = '---\n? [one] Сұрақ?\n| Second line\n- A\n+ B\n? Choose two\n+ Red\n- Blue\n+ Green';
const source = header + body;
const parse = text => parseQuiz(Buffer.from(text), 'nested/test.quiz.txt').data;
const quiz = { ...parse(source), revision: 'v1' };

test('необязательное описание, календарные даты и группы', async t => {
  const plain = source.replace('@description: A small quiz\n', '');
  assert.equal(parse(plain).description, undefined);
  assert.equal(parse(source).description, 'A small quiz');
  for (const date of ['2025-02-29', '2026-13-01', '26-2-1', '2026-02-30']) {
    assert.throws(() => parse('@exam-date: ' + date + '\n' + plain), /test.quiz.txt:1:/);
  }
  assert.equal(parse('@exam-date: 2028-02-29\n' + plain)['exam-date'], '2028-02-29');
  const root = await mkdtemp(path.join(os.tmpdir(), 'juzqadam-group-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  await mkdir(path.join(root, 'tests'));
  const first = '@translation-group: maths\n@exam-date: 2026-12-15\n' + plain;
  await writeFile(path.join(root, 'tests', 'a.quiz.txt'), first);
  const second = path.join(root, 'tests', 'b.quiz.txt');
  await writeFile(second, first);
  await assert.rejects(build(root, true), /b.quiz.txt:1: повтор языка/);
  const russian = first.replace('@language: kk', '@language: ru');
  await writeFile(second, russian.replace('12-15', '12-16'));
  await assert.rejects(build(root, true), /b.quiz.txt:1: разные даты/);
  await writeFile(second, russian);
  assert.equal(await build(root, true), 2);
});

test('Алматы, пороги, выбор рекомендации и языка карточки', () => {
  const now = new Date('2026-12-14T19:00:00Z');
  assert.equal(daysUntil('2026-12-15', now), 0);
  assert.equal(daysUntil('2026-12-15', new Date(now - 1)), 1);
  assert.deepEqual([15,14,8,7,4,3,1,0,-1].map(examStatus),
    ['later','prepare','prepare','soon','soon','urgent','urgent','today','past']);
  const items = ['kk','ru'].map(language => ({language, id:language, 'translation-group':'sample', 'exam-date':'2026-12-16'}));
  const past = {id:'old','exam-date':'2026-12-14'};
  assert.equal(groupsOf(items,'ru')[0].display.id, 'ru');
  assert.equal(groupsOf(items.slice(0,1),'ru')[0].display.id, 'kk');
  assert.equal(recommend([past,...items], e => ({state:'finished', score:e.id === 'ru' ? 40 : 80}), now).id, 'ru');
  assert.equal(recommend([past,...items], e => e.id === 'ru' ? {state:'active'} : null, now).id, 'ru');
});

test('бюджет основных ресурсов — 100 000 байт до сжатия', async () => {
  const web = new URL('../web/', import.meta.url);
  const files = await readdir(web, { recursive: true });
  let bytes = 0;
  for (const name of files) {
    const info = await stat(new URL(name.replaceAll('\\', '/'), web));
    if (info.isFile()) bytes += info.size;
  }
  assert.ok(bytes <= 100_000, `Основные ресурсы занимают ${bytes} байт`);
});

test('UTF-8, BOM, CRLF, LF, продолжения, пустые строки и индексы ответов', () => {
  const base = parse(source);
  assert.deepEqual(base, parse('\ufeff' + source.replaceAll('\n', '\r\n') + '\r\n\r\n'));
  assert.equal(base.questions[0].text, 'Сұрақ?\nSecond line');
  assert.deepEqual(base.questions.map(q => q.correct), [[1], [0, 2]]);
  assert.deepEqual(base.questions.map(q => q.id), ['one', 'q2']);
  assert.equal(parse(header + '@sample: def hi():\n|     pass\n|\n' + body).sample, 'def hi():\n    pass\n');
  assert.equal(parse(source.replace('Сұрақ?', '<b>Text</b>')).questions[0].text, '<b>Text</b>\nSecond line');
});
const invalid = [
  ['неизвестное поле', source.replace('@title:', '@name:'), 1],
  ['пустое поле', source.replace('Тест', ' '), 1],
  ['обязательное поле', source.replace('@subject: Пән\n', ''), 5],
  ['повтор поля', header + '@title: Again\n' + body, 6],
  ['пустой тест', header + '---', 6],
  ['разделитель', header.trimEnd(), 5],
  ['версия', source.replace('@version: 1', '@version: zero'), 5],
  ['язык', source.replace('@language: kk', '@language: ??'), 4],
  ['идентификатор файла', header + '@id: ../test\n' + body, 6],
  ['идентификатор вопроса', source.replace('[one]', '[bad id]'), 7],
  ['повтор идентификатора', source.replace('? Choose two', '? [one] Choose two'), 11],
  ['конфликт явного и позиционного id', source.replace('[one]', '[q2]'), 11],
  ['пустой вопрос', source.replace('? [one] Сұрақ?', '?'), 7],
  ['варианты до вопроса', header + '---\n+ Answer', 7],
  ['мало вариантов', header + '---\n? Q\n+ Yes', 7],
  ['нет правильного ответа', header + '---\n? Q\n- Yes\n- No', 7],
  ['повтор ответа', header + '---\n? Q\n+ Yes\n- Yes', 9],
  ['пустой вариант', header + '---\n? Q\n+', 8],
  ['неожиданное продолжение', source + '\n| late', 15],
  ['неверная кодировка', Buffer.concat([Buffer.from(header), Buffer.from([0xff])]), 6]
];
for (const [name, data, line] of invalid) {
  test('Ошибка с файлом и строкой — ' + name, () => {
    assert.throws(() => parse(data), error => error.message.startsWith(`nested/test.quiz.txt:${line}:`));
  });
}

test('рекурсивное добавление, стабильность id, новая ревизия и сохранность последней рабочей сборки', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'quizflow-check-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tests = path.join(root, 'tests');
  await mkdir(path.join(tests, 'nested'), { recursive: true });
  await mkdir(path.join(root, 'web'));
  await writeFile(path.join(root, 'web', 'index.html'), '<!doctype html>');
  const catalog = async () => JSON.parse(await readFile(path.join(root, 'dist', 'catalog.json'), 'utf8'));
  assert.equal(await build(root), 0);
  assert.deepEqual(await catalog(), []);
  const file = path.join(tests, 'nested', 'first.quiz.txt');
  await writeFile(file, source);
  assert.equal(await build(root), 1);
  const [first] = await catalog();
  assert.equal(first.count, 2);
  assert.equal('questions' in first, false);
  const full = JSON.parse(await readFile(path.join(root, 'dist', first.url), 'utf8'));
  assert.equal(full.questions.length, 2);
  assert.equal(full.revision, first.revision);
  await writeFile(file, '@title-kk: Сынақ\n@title-ru: Пример\n' + source);
  await build(root);
  const [translated] = await catalog();
  assert.equal(translated['title-kk'], 'Сынақ');
  assert.equal(translated['title-ru'], 'Пример');
  assert.equal(translated.revision, first.revision);
  await writeFile(file, source.replace('Choose two', 'Choose two colours'));
  await writeFile(path.join(tests, 'another.quiz.txt'), '@id: fixed\n' + source);
  await writeFile(path.join(tests, 'ignored.txt'), 'invalid');
  assert.equal(await build(root), 2);
  const second = (await catalog()).find(e => e.id === first.id);
  assert.notEqual(second.url, first.url);
  await rename(path.join(tests, 'another.quiz.txt'), path.join(tests, 'nested', 'moved.quiz.txt'));
  await build(root);
  const stable = await catalog();
  assert.ok(stable.some(e => e.id === 'fixed'));
  await writeFile(path.join(tests, 'bad.quiz.txt'), '@id: fixed\n' + source);
  await assert.rejects(build(root), /nested\/moved\.quiz\.txt:1:.*bad\.quiz\.txt:1/);
  assert.deepEqual(await catalog(), stable);
  await writeFile(path.join(tests, 'bad.quiz.txt'), source + '\n!');
  await assert.rejects(build(root), /bad\.quiz\.txt:15:/);
  assert.deepEqual(await catalog(), stable);
  assert.equal(JSON.parse(await readFile(path.join(root, 'dist', second.url))).questions.length, 2);
  assert.equal((await readdir(path.join(root, 'dist', 'data'))).length, 2);
});

test('точный множественный выбор, пропуск, замена и повторение', () => {
  const a = newAttempt(quiz, defaults);
  const [one, multi] = quiz.questions;
  assert.equal(result(quiz, a).skipped, 2);
  setAnswer(a, one, 0, true);
  setAnswer(a, one, 1, true);
  assert.deepEqual(selected(a, one.id), [1]);
  setAnswer(a, multi, 0, true);
  assert.deepEqual(result(quiz, a), { right: 1, wrong: 1, skipped: 0, percent: 50, retry: [multi.id] });
  setAnswer(a, multi, 2, true);
  assert.equal(result(quiz, a).percent, 100);
  setAnswer(a, multi, 1, true);
  assert.equal(result(quiz, a).wrong, 1);
  setAnswer(a, multi, 1, false);
  setAnswer(a, one, 1, false);
  assert.equal(result(quiz, a).skipped, 1);
  const practice = newAttempt(quiz, defaults, result(quiz, a).retry);
  assert.deepEqual(practice.order, [one.id]);
  assert.deepEqual(practice.answers, {});
  a.finished = true;
  setAnswer(a, one, 0, true);
  assert.deepEqual(selected(a, one.id), []);
});

test('перемешанная попытка и проверка сохранения после сериализации', t => {
  t.mock.method(Math, 'random', () => 0);
  const a = newAttempt(quiz, { mode: 'scroll', shuffleQuestions: true, shuffleOptions: true });
  assert.deepEqual(a.order, ['q2', 'one']);
  assert.deepEqual(a.options.one, [1, 0]);
  visit(a, 1);
  assert.deepEqual(a.visited, ['q2', 'one']);
  const restored = JSON.parse(JSON.stringify(a));
  assert.ok(validAttempt(restored, quiz));
  assert.deepEqual(restored, a);
  for (const damage of [{ current: -1 }, { mode: 'unknown' }, { revision: 'old' }, { order: ['one','one'] },
    { options: { ...a.options, one: [1,1] } }, { answers: { one: [0,1] } }, { answers: { one: [9] } }, { answers: { other: [0] } }]) {
    assert.equal(validAttempt({ ...restored, ...damage }, quiz), false);
  }
  assert.equal(clock(65100), '01:05');
  assert.equal(clock(3601000), '1:00:01');
});
