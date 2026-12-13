// Writes every data-driven answer in data/lessons.json from data/facts.json, and the file sizes
// in the files list. Run it after tools/make_data.py whenever the AF3 runs are redone:
//   node tools/fill_answers.mjs
// Questions without a "fact" are left alone, so dashboard edits to them are kept.
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerFor } from '../js/fold/facts.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = JSON.parse(readFileSync(join(root, 'data/lessons.json'), 'utf8'));
const facts = JSON.parse(readFileSync(join(root, 'data/facts.json'), 'utf8'));
let n = 0;
for (const l of site.lessons) for (const e of l.exercises) for (const q of e.questions || []) {
  if (q.fact === undefined) continue;
  const a = answerFor(q, facts);
  if (JSON.stringify(a) !== JSON.stringify(q.answer)) { console.log(`${l.id}/${e.id}: ${JSON.stringify(q.answer)} -> ${JSON.stringify(a)}`); q.answer = a; n++; }
}
const human = b => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
for (const f of site.files) { try { f.size = human(statSync(join(root, 'data/files', f.name)).size); } catch { f.size = 'missing'; } }
writeFileSync(join(root, 'data/lessons.json'), JSON.stringify(site, null, 1) + '\n');
console.log(`${n} answers updated`);
