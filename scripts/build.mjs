import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest, parseQuiz } from './quiz.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));

// HTML, static imports, lazy imports and SVG references share one cache version.
async function versionAssets(directory) {
  const files = (await readdir(directory)).filter(name => /\.(html|js|css|svg)$/.test(name)).sort();
  const sources = new Map();
  for (const file of files) sources.set(file, await readFile(path.join(directory, file), 'utf8'));
  const version = digest(JSON.stringify([...sources]));
  for (const [file, source] of sources) {
    const updated = source.replaceAll('\r\n', '\n').replace(/\.\/([\w.-]+\.(?:js|css|svg))(?=['"#)])/g,
      (url, target) => sources.has(target) ? url + '?v=' + version : url);
    if (source !== updated) await writeFile(path.join(directory, file), updated);
  }
}

async function* quizFiles(root, relative = '') {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true });
  entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  for (const entry of entries) {
    const file = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) yield* quizFiles(root, file);
    else if (entry.isFile() && file.endsWith('.quiz.txt')) yield file;
  }
}

export async function build(root = project, checkOnly = false) {
  const sources = path.join(root, 'tests');
  const quizzes = [];
  const ids = new Map();
  const groups = new Map();
  for await (const file of quizFiles(sources)) {
    const bytes = await readFile(path.join(sources, file));
    if (bytes.length === 0) continue;
    const { data, idLine, groupLine } = parseQuiz(bytes, file);
    if (ids.has(data.id)) throw new Error(`${file}:${idLine}: @id «${data.id}» уже встречается в ${ids.get(data.id)}`);
    ids.set(data.id, `${file}:${idLine}`);
    const { questions, ...metadata } = data;
    const { 'exam-date': date, 'translation-group': group, 'title-kk': kkTitle, 'title-ru': ruTitle, ...attemptContent } = data;
    if (group) {
      const versions = groups.get(group) ?? new Map();
      const language = Intl.getCanonicalLocales(data.language)[0];
      if (versions.has(language)) throw new Error(`${file}:${groupLine}: повтор языка ${language} в группе ${group}`);
      if (versions.size && versions.values().next().value !== date) throw new Error(`${file}:${groupLine}: разные даты экзамена в группе ${group}`);
      versions.set(language, date);
      groups.set(group, versions);
    }
    const revision = digest(JSON.stringify(attemptContent));
    const asset = digest(JSON.stringify(data));
    const url = `data/${data.id}.${asset}.json`;
    quizzes.push({
      entry: { ...metadata, revision, ...(asset !== revision && { asset }), count: questions.length, url },
      body: { id: data.id, revision, 'exam-date': date, 'translation-group': group, questions }
    });
  }
  if (checkOnly) return quizzes.length;

  const stage = await mkdtemp(path.join(root, '.quizflow-build-'));
  const next = path.join(stage, 'next');
  const previous = path.join(stage, 'previous');
  const output = path.join(root, 'dist');
  let movedPrevious = false;
  let preserveBackup = false;
  try {
    await cp(path.join(root, 'web'), next, { recursive: true });
    await versionAssets(next);
    await mkdir(path.join(next, 'data'));
    for (const { entry, body } of quizzes) {
      await writeFile(path.join(next, entry.url), JSON.stringify(body));
    }
    await writeFile(path.join(next, 'catalog.json'), JSON.stringify(quizzes.map(q => q.entry)));
    try {
      await rename(output, previous);
      movedPrevious = true;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    try {
      await rename(next, output);
    } catch (error) {
      if (movedPrevious) {
        preserveBackup = true;
        await rename(previous, output);
        preserveBackup = false;
      }
      throw error;
    }
  } finally {
    if (!preserveBackup) await rm(stage, { recursive: true, force: true });
  }
  return quizzes.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const check = process.argv.includes('--check');
    const count = await build(project, check);
    console.log(`${check ? 'Проверено тестов' : 'Сборка dist готова. Тестов'}: ${count}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
