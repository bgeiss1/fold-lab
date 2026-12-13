// Walks every exercise in a real browser: loads the page, does what the checks ask, types the
// stored answers, and confirms the exercise is marked done. Needs Playwright and a running server:
//   node serve.mjs &   then   node tests/walk.mjs
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = JSON.parse(readFileSync(join(root, 'data/lessons.json'), 'utf8'));
const seq = JSON.parse(readFileSync(join(root, 'data/af3/ns3_atp/tokens.json'), 'utf8')).seq;
const base = process.env.BASE || 'http://localhost:8008/';

// A JSON that meets every input requirement an exercise can ask for.
const full = JSON.stringify({ name: 'ns3_atp', modelSeeds: [1, 2, 3, 4, 5], sequences: [{ protein: { id: 'A', sequence: seq } }, { ligand: { id: 'B', ccdCodes: ['ATP'] } }], dialect: 'alphafold3', version: 4 }, null, 1);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
let pass = 0, fail = 0;
for (const l of site.lessons) for (const e of l.exercises) {
  const name = `${l.id}/${e.id}`;
  await page.goto(`${base}lesson.html?l=${l.id}&e=${e.id}`);
  await page.waitForFunction(() => document.getElementById('status').hidden, null, { timeout: 30000 }).catch(() => {});
  if (e.panel.type === 'builder') await page.fill('#json', full).then(() => page.dispatchEvent('#json', 'input'));
  for (const c of e.checks || []) if (c.type === 'event') await page.evaluate(([n, w]) => window.fold.event(n, w), [c.name, c.with ?? null]);
  for (const [k, q] of (e.questions || []).entries()) {
    if (q.type === 'choice') await page.check(`.q[data-k="${k}"] input[value="${q.answer.replace(/"/g, '\\"')}"]`);
    else { await page.fill(`#q${k}`, String(Array.isArray(q.answer) ? q.answer[0] : q.answer)); await page.press(`#q${k}`, 'Enter'); }
  }
  await page.waitForTimeout(300);
  const done = await page.isVisible('#done-msg');
  if (done) pass++; else { fail++; console.error(`FAIL ${name} is not marked done`); }
}
await browser.close();
if (errors.length) { fail++; console.error('page errors:\n' + errors.join('\n')); }
console.log(`${pass} exercises done, ${fail} failed`);
process.exit(fail ? 1 : 0);
