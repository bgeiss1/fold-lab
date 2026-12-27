// The exercise editor's working copy, and the part of the local server that saves and publishes it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { cloneCopy, diffCopies, addScenario, removeScenario, blankScenario, makeBundle, mergeImport } from '../../practice/js/admin-core.js';
import { handler } from '../../serve.mjs';
import { gitStatus, publishLive } from '../../tools/practice_server.mjs';

const root = new URL('../../practice/', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root)));
const manifest = read('scenarios/tracks.json');
const files = {};
const tutorials = {};
for (const t of manifest.tracks) {
  for (const p of t.scenarios) files[p] = read(`scenarios/${p}.json`);
  tutorials[t.id] = read(`tutorials/${t.id}.json`);
}
const live = { manifest, files, tutorials };

test('edits, additions and removals show up as changes', () => {
  const work = cloneCopy(live);
  assert.equal(diffCopies(live, work).count, 0);
  work.files['boltz/02-first-fold'].title = 'Changed';
  const added = addScenario(work, blankScenario('chai', 'chai-new'));
  removeScenario(work, 'mpnn/01-find');
  work.tutorials.boltz.lessons[0].title = 'Changed';
  const d = diffCopies(live, work);
  assert.ok(d.changed.includes('boltz/02-first-fold'));
  assert.deepEqual([d.added, d.removed, d.tutorials], [[added], ['mpnn/01-find'], ['boltz']]);
});

test('a downloaded bundle loads again', () => {
  const bundle = JSON.parse(JSON.stringify(makeBundle(live, 'boltz')));
  bundle.scenarios['boltz/01-help'].title = 'From a TA';
  const r = mergeImport(cloneCopy(live), bundle);
  assert.deepEqual([r.errors, r.changed], [[], ['boltz/01-help']]);
});

async function withServer(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'fold-practice-'));
  await mkdir(path.join(dir, 'practice/scenarios/boltz'), { recursive: true });
  await writeFile(path.join(dir, 'practice/index.html'), '<h1>hi</h1>');
  await writeFile(path.join(dir, 'practice/scenarios/boltz/01-old.json'), '{}');
  const server = createServer(handler(dir)).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/practice/`;
  try {
    await fn(base, path.join(dir, 'practice'), (b) => fetch(`${base}__local/save`, { method: 'POST', body: JSON.stringify(b) }));
  } finally {
    server.close();
  }
}

test('saves and removes exercise files, and nothing else', async () => {
  await withServer(async (base, dir, save) => {
    assert.equal((await (await fetch(`${base}__local`)).json()).local, true);
    const res = await save({ write: { 'scenarios/tracks.json': '{"version":2}\n', 'tutorials/boltz.json': '{}\n' }, remove: ['scenarios/boltz/01-old.json'] });
    assert.deepEqual([res.status, (await res.json()).saved], [200, 3]);
    assert.equal(await readFile(path.join(dir, 'scenarios/tracks.json'), 'utf8'), '{"version":2}\n');
    await assert.rejects(access(path.join(dir, 'scenarios/boltz/01-old.json')));
    for (const bad of [{ write: { 'index.html': '{}' } }, { write: { 'scenarios/../index.html': '{}' } }, { write: { '../data/lessons.json': '{}' } }, { remove: ['scenarios/boltz'] }, { write: { 'scenarios/tracks.json': '{}', 'scenarios/a/b.json': 'not json' } }]) {
      assert.equal((await save(bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal(await readFile(path.join(dir, 'index.html'), 'utf8'), '<h1>hi</h1>');
    assert.equal(await readFile(path.join(dir, 'scenarios/tracks.json'), 'utf8'), '{"version":2}\n', 'a bad request changes nothing');
    assert.equal((await fetch(`${base}__local/save`)).status, 405);
    assert.equal((await fetch(`${base}__local/publish`)).status, 405);
  });
});

test('publishes the saved exercises, with anything newer on GitHub, and leaves other files alone', async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'fold-git-'));
  const g = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  const [origin, seed, mine] = ['origin.git', 'seed', 'mine'].map((d) => path.join(base, d));
  g(base, 'init', '--quiet', '--bare', '-b', 'main', origin);
  g(base, 'init', '--quiet', '-b', 'main', seed);
  const who = (cwd) => { g(cwd, 'config', 'user.email', 't@example.com'); g(cwd, 'config', 'user.name', 'T'); };
  who(seed);
  await mkdir(path.join(seed, 'practice/scenarios'), { recursive: true });
  await writeFile(path.join(seed, 'practice/scenarios/tracks.json'), '{"version":1}\n');
  await writeFile(path.join(seed, 'app.js'), 'old\n');
  g(seed, 'add', '-A');
  g(seed, 'commit', '--quiet', '-m', 'seed');
  g(seed, 'remote', 'add', 'origin', origin);
  g(seed, 'push', '--quiet', 'origin', 'main');
  g(base, 'clone', '--quiet', origin, mine);
  who(mine);
  await writeFile(path.join(seed, 'README.md'), 'hi\n');
  g(seed, 'add', '-A');
  g(seed, 'commit', '--quiet', '-m', 'readme');
  g(seed, 'push', '--quiet', 'origin', 'main');

  await writeFile(path.join(mine, 'practice/scenarios/tracks.json'), '{"version":2}\n');
  await mkdir(path.join(mine, 'practice/tutorials'));
  await writeFile(path.join(mine, 'practice/tutorials/boltz.json'), '{}\n');
  await writeFile(path.join(mine, 'app.js'), 'half done\n');
  const before = await gitStatus(mine);
  assert.deepEqual(before.files.sort(), ['practice/scenarios/tracks.json', 'practice/tutorials/boltz.json']);
  assert.equal(before.behind, 1);
  assert.equal((await publishLive(mine)).committed, 2);
  assert.equal(g(origin, 'show', 'main:practice/scenarios/tracks.json'), '{"version":2}\n');
  assert.equal(g(origin, 'show', 'main:README.md'), 'hi\n');
  assert.equal(g(origin, 'show', 'main:app.js'), 'old\n');
  assert.deepEqual((await gitStatus(mine)).files, []);
  assert.equal((await publishLive(mine)).committed, 0);
});
