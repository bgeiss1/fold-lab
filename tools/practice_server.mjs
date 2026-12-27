// The part of the local server the exercise editor (practice/admin.html) talks to:
//   GET  /practice/__local          says it is running on this computer
//   POST /practice/__local/save     writes practice/scenarios/ and practice/tutorials/
//   GET  /practice/__local/git      what saved changes the live site doesn't have yet
//   POST /practice/__local/publish  commits those two folders and pushes to main, which GitHub
//                                   Pages deploys
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

// Only these can be written: scenarios/tracks.json, scenarios/<tool>/<name>.json,
// tutorials/<tool>.json, all inside practice/.
const WRITABLE = /^(scenarios\/(tracks|[a-z0-9_-]+\/[a-z0-9_-]+)|tutorials\/[a-z0-9_-]+)\.json$/i;
const LIVE = 'main';
const CONTENT = ['practice/scenarios', 'practice/tutorials'];

// Writes { write: { path: text }, remove: [path] } into practice/. Every path and file is checked
// before anything is touched, so a bad request changes nothing.
export async function saveScenarios(practice, { write = {}, remove = [] }) {
  const all = [...Object.keys(write), ...remove];
  const bad = all.filter((p) => !WRITABLE.test(p));
  if (bad.length) throw new Error(`not a file the dashboard may write: ${bad.join(', ')}`);
  for (const text of Object.values(write)) JSON.parse(text);
  for (const [p, text] of Object.entries(write)) {
    const abs = path.join(practice, p);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, text);
  }
  for (const p of remove) await fs.rm(path.join(practice, p), { force: true });
  return all.length;
}

function git(root, args) {
  return new Promise((resolve, reject) =>
    execFile('git', args, { cwd: root, timeout: 120000 }, (e, out, err) => (e ? reject(new Error(String(err || out || e.message).trim())) : resolve(String(out)))),
  );
}

const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);

// What publishing would send: saved exercise files that differ from the live site, and how many
// other changed files come along. root is the Fold Lab folder.
export async function gitStatus(root) {
  try {
    await git(root, ['rev-parse', '--is-inside-work-tree']);
  } catch {
    return { git: false };
  }
  let fetched = true;
  try {
    await git(root, ['fetch', '--quiet', 'origin', LIVE]);
  } catch {
    fetched = false;
  }
  let files = [];
  let ahead = 0;
  let behind = 0;
  let codeFiles = 0;
  try {
    files = lines(await git(root, ['diff', '--name-only', `origin/${LIVE}`, '--', ...CONTENT]));
    ahead = Number((await git(root, ['rev-list', '--count', `origin/${LIVE}..HEAD`])).trim());
    behind = Number((await git(root, ['rev-list', '--count', `HEAD..origin/${LIVE}`])).trim());
    if (ahead) codeFiles = lines(await git(root, ['diff', '--name-only', `origin/${LIVE}`, 'HEAD'])).filter((f) => !CONTENT.some((c) => f.startsWith(`${c}/`))).length;
  } catch {
    // No origin/main yet.
  }
  files = [...new Set([...files, ...lines(await git(root, ['ls-files', '--others', '--exclude-standard', '--', ...CONTENT]))])];
  return { git: true, fetched, files, ahead, behind, codeFiles };
}

// Commits the saved exercises, brings in anything newer on GitHub, and pushes. Stops without
// pushing if the two copies can't be combined automatically.
export async function publishLive(root, { message = 'Update tool exercises from the dashboard' } = {}) {
  await git(root, ['rev-parse', '--is-inside-work-tree']);
  await git(root, ['add', '-A', '--', ...CONTENT]);
  const staged = lines(await git(root, ['diff', '--cached', '--name-only', '--', ...CONTENT]));
  if (staged.length) await git(root, ['commit', '--quiet', '-m', message, '--', ...CONTENT]);
  await git(root, ['fetch', '--quiet', 'origin', LIVE]);
  try {
    await git(root, ['merge-base', '--is-ancestor', `origin/${LIVE}`, 'HEAD']);
  } catch {
    try {
      await git(root, ['merge', '--quiet', '--no-edit', `origin/${LIVE}`]);
    } catch (e) {
      await git(root, ['merge', '--abort']).catch(() => {});
      throw new Error(`Your copy and GitHub both changed the same files, so nothing was pushed. (${e.message.split('\n')[0]})`);
    }
  }
  await git(root, ['push', '--quiet', 'origin', `HEAD:${LIVE}`]);
  const commit = (await git(root, ['rev-parse', '--short', 'HEAD'])).trim();
  const remote = (await git(root, ['remote', 'get-url', 'origin'])).trim();
  return { committed: staged.length, commit, repo: remote.match(/github\.com[:/]([^/]+\/[^/.]+)/)?.[1] ?? null };
}

// Answers a /practice/__local request, or returns null if the address is not one.
export async function practiceApi(root, method, url, readBody) {
  const m = url.match(/^\/practice\/__local(?:\/(save|git|publish))?$/);
  if (!m) return null;
  const post = m[1] === 'save' || m[1] === 'publish';
  if (post !== (method === 'POST')) return { status: 405, out: { error: post ? 'use POST' : 'use GET' } };
  try {
    if (!m[1]) return { status: 200, out: { local: true } };
    if (m[1] === 'git') return { status: 200, out: await gitStatus(root) };
    const body = JSON.parse((await readBody()) || '{}');
    if (m[1] === 'save') return { status: 200, out: { saved: await saveScenarios(path.join(root, 'practice'), body) } };
    return { status: 200, out: await publishLive(root, { message: body.message || undefined }) };
  } catch (e) {
    return { status: 400, out: { error: e.message } };
  }
}
