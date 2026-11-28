import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const branch = 'refs/heads/gh-pages';
function git(args, options = {}) {
  return execFileSync('git', args, {
    cwd: root, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'], ...options
  }).trim();
}

async function publish() {
  const remote = git(['ls-remote', '--heads', 'origin', branch]);
  const parent = remote.split(/\s/)[0];
  if (parent) git(['fetch', '--no-tags', '--no-write-fetch-head', 'origin', parent]);
  const gitDir = git(['rev-parse', '--absolute-git-dir']);
  const temp = await mkdtemp(path.join(tmpdir(), 'quizflow-deploy-'));
  try {
    // Stage the complete snapshot in a fresh index, isolated from the source branch.
    const index = { cwd: dist, env: { ...process.env, GIT_INDEX_FILE: path.join(temp, 'index') } };
    const args = ['--git-dir', gitDir, '--work-tree', dist, '-c', 'core.autocrlf=false'];
    git([...args, 'add', '--all', '--force', '--', '.'], index);
    const tree = git([...args, 'write-tree'], index);
    if (parent && git(['rev-parse', parent + '^{tree}']) === tree) {
      console.log('В gh-pages уже опубликована эта сборка.');
      return;
    }
    const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', 'Publish juzqadam']);
    git(['push', 'origin', commit + ':' + branch]);
    console.log('Сборка отправлена в origin/gh-pages.');
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

try { await publish(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
