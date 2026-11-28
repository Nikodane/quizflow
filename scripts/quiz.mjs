import { createHash } from 'node:crypto';

export function digest(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 20);
}

const required = ['title', 'subject', 'language', 'version'];
const fields = new Set([...required, 'title-kk', 'title-ru', 'description', 'id', 'featured', 'sample', 'filename', 'exam-date', 'translation-group']);
const identifier = /^[a-z][a-z0-9-]{0,79}$/;

export function parseQuiz(bytes, file) {
  function fail(line, message) {
    throw new Error(`${file}:${line}: ${message}`);
  }

  let source;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    const lines = Buffer.from(bytes).toString('latin1').split('\n');
    for (const [i, line] of lines.entries()) {
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(line, 'latin1'));
      } catch {
        fail(i + 1, 'ожидается текст в кодировке UTF-8');
      }
    }
  }
  const lines = source.split(/\r?\n/);
  const meta = Object.create(null);
  const positions = new Map();
  const questions = [];
  const used = new Set();
  let separated = false;
  let question;
  let questionLine;
  let continued = '';

  function finishQuestion() {
    if (!question) return;
    if (question.options.length < 2) fail(questionLine, 'нужно хотя бы два варианта ответа');
    if (!question.correct.length) fail(questionLine, 'у вопроса нет правильного ответа (+)');
    questions.push(question);
  }

  for (const [index, raw] of lines.entries()) {
    const n = index + 1;
    const line = raw.trim();
    if (!line) continue;
    if (!separated) {
      if (line === '---') {
        for (const key of required) {
          if (!positions.has(key)) fail(n, `отсутствует обязательное поле @${key}`);
        }
        separated = true;
        continued = '';
        continue;
      }
      if (continued === 'sample' && /^\|(?:\s|$)/.test(line)) {
        meta.sample += '\n' + raw.trimStart().slice(1).replace(/^ /, '').trimEnd();
        continue;
      }
      const match = /^@([a-z-]+):\s*(.*)$/.exec(line);
      if (!match) fail(n, 'ожидалось @поле: значение или разделитель ---');
      const [, key, value] = match;
      if (!value && key !== 'description') fail(n, 'укажите значение @' + key);
      if (key === 'exam-date') {
        const date = new Date(value + 'T00:00:00Z');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+date) ||
            date.toISOString().slice(0, 10) !== value) fail(n, 'ожидается календарная дата YYYY-MM-DD');
      }
      if (key === 'translation-group' && !identifier.test(value)) fail(n, 'недопустимая группа переводов');
      if (!fields.has(key)) fail(n, `неизвестное поле @${key}`);
      if (positions.has(key)) fail(n, `поле @${key} уже указано в строке ${positions.get(key)}`);
      if (key === 'id' && !identifier.test(value)) fail(n, 'недопустимый @id');
      if (key === 'version' && !/^[1-9]\d*$/.test(value)) fail(n, '@version должен быть положительным целым числом');
      if (key === 'language') {
        try { Intl.getCanonicalLocales(value); } catch { fail(n, 'недопустимый языковой тег @language'); }
      }
      if (key === 'featured' && !['true', 'false'].includes(value)) fail(n, '@featured принимает true или false');
      meta[key] = value;
      positions.set(key, n);
      continued = key;
      continue;
    }
    if (line.startsWith('?')) {
      finishQuestion();
      const match = /^\?\s+(?:\[([^\]]+)\]\s+)?(.+)$/.exec(line);
      if (!match || (!match[1] && match[2].startsWith('['))) fail(n, 'ожидалось ? текст или ? [id] текст');
      const id = match[1] ?? `q${questions.length + 1}`;
      if (!identifier.test(id)) fail(n, 'недопустимый идентификатор вопроса');
      if (used.has(id)) fail(n, `повтор идентификатора вопроса «${id}»`);
      used.add(id);
      question = { id, text: match[2], options: [], correct: [] };
      questionLine = n;
      continued = 'question';
    } else if (continued === 'question' && /^\|(?:\s|$)/.test(line)) {
      question.text += '\n' + raw.trimStart().slice(1).replace(/^ /, '').trimEnd();
    } else if (/^[+-]\s+\S/.test(line) && question) {
      const option = line.slice(1).trim();
      if (question.options.includes(option)) fail(n, 'вариант ответа уже указан');
      if (line[0] === '+') question.correct.push(question.options.length);
      question.options.push(option);
      continued = '';
    } else {
      fail(n, 'ожидались вопрос (?), его продолжение (|) или вариант ответа (+ или -)');
    }
  }
  if (!separated) fail(lines.length, 'нет разделителя ---');
  finishQuestion();
  if (!questions.length) fail(lines.length, 'тест не содержит вопросов');
  if (meta.filename && !meta.sample) fail(positions.get('filename'), 'для @filename укажите @sample');
  const id = meta.id ?? `quiz-${digest(file.normalize('NFC'))}`;
  const data = { ...meta, id, featured: meta.featured === 'true', questions };
  return { data, idLine: positions.get('id') ?? 1, groupLine: positions.get('translation-group') };
}
