// Every scenario must be well formed and solvable by its reference solution
// for many random draws. GitHub Actions runs this before the site updates.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate } from '../../practice/engine/validate.js';

const root = new URL('../../practice/scenarios/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('tracks.json', root)));
const seen = new Set();

for (const track of manifest.tracks) {
  for (const path of track.scenarios) {
    test(`${path}`, () => {
      const def = JSON.parse(readFileSync(new URL(`${path}.json`, root)));
      assert.equal(def.track, track.id, 'scenario "track" must match the track it is listed under');
      assert.ok(!seen.has(def.id), `duplicate scenario id ${def.id}`);
      seen.add(def.id);
      const { errors } = validate(def, { seeds: 25 });
      assert.deepEqual(errors, []);
    });
  }
}

test('track ids are unique', () => {
  const ids = manifest.tracks.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('tracks.json names the term', () => {
  assert.ok(manifest.term, 'tracks.json names the term');
});

// Every tutorial lesson must be well formed, and every Try it solvable.
for (const track of manifest.tracks) {
  const file = new URL(`../../practice/tutorials/${track.id}.json`, import.meta.url);
  test(`tutorial ${track.id}`, async () => {
    const { validateTutorial } = await import('../../practice/engine/tutorial.js');
    const tut = JSON.parse(readFileSync(file));
    assert.equal(tut.track, track.id);
    const ids = track.scenarios.map((p) => JSON.parse(readFileSync(new URL(`${p}.json`, root))).id);
    assert.deepEqual(validateTutorial(tut, ids, { seeds: 5 }), []);
  });
}

test('tracks open and close by date', async () => {
  const { trackOpen } = await import('../../practice/engine/tutorial.js');
  const day = new Date(2026, 10, 3);
  assert.equal(trackOpen({}, day), true);
  assert.equal(trackOpen({ available: false }, day), false);
  assert.equal(trackOpen({ available: false, opens: '2026-11-03' }, day), true);
  assert.equal(trackOpen({ available: false, opens: '2026-11-04' }, day), false);
});

test('every tool card on the home page has its lessons and exercises here', () => {
  const { tools } = JSON.parse(readFileSync(new URL('../../data/lessons.json', import.meta.url)));
  assert.deepEqual(tools.items.map((t) => t.id).sort(), manifest.tracks.map((t) => t.id).sort());
});
