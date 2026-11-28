import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest, parseQuiz } from './quiz.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));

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
  for await (const file of quizFiles(sources)) {
    const { data, idLine } = parseQuiz(await readFile(path.join(sources, file)), file);
    if (ids.has(data.id)) throw new Error(`${file}:${idLine}: @id «${data.id}» уже встречается в ${ids.get(data.id)}`);
    ids.set(data.id, `${file}:${idLine}`);
    const { questions, ...metadata } = data;
    const revision = digest(JSON.stringify(data));
    const url = `data/${data.id}.${revision}.json`;
    quizzes.push({
      entry: { ...metadata, revision, count: questions.length, url },
      body: { id: data.id, revision, questions }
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
