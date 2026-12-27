// Tests for Fold Lab. Run with: npm test
// (On a Mac without npm: ELECTRON_RUN_AS_NODE=1 "/Applications/Visual Studio Code.app/Contents/MacOS/Code" tests/run.mjs)
//
// 1. data/lessons.json has the right shape and its prose follows the style rules.
// 2. Every answer that comes from the AF3 data still matches data/facts.json.
// 3. The prepared data agrees with itself: ranking table, top model, ranking score formula, PAE size.
// 4. The AF3 input checker accepts what AF3 accepts and refuses what it refuses.
// 5. The lesson checks, the local server and the Pages build.
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { validateSite } from '../js/validate.js';
import { saveLessons, handler } from '../serve.mjs';
import { isRight } from '../js/questions.js';
import { matches, answerFor, DERIVE } from '../js/fold/facts.js';
import { checkInput, meets } from '../js/fold/af3input.js';
import { checkState } from '../js/fold/panels.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.error('FAIL ' + what); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const J = p => JSON.parse(readFileSync(join(root, p), 'utf8'));

// ---------------------------------------------------------------- 1. lessons.json
const site = J('data/lessons.json');
const facts = J('data/facts.json');
const problems = validateSite(site);
ok(problems.length === 0, 'lessons.json is valid: ' + problems.join(' | '));
ok(site.lessons.length === 11, 'there are 11 lessons');
for (const f of site.files) ok(existsSync(join(root, 'data/files', f.name)), `data file ${f.name} exists`);
for (const l of site.lessons) for (const e of l.exercises) ok(e.hints.length > 0, `${l.id}/${e.id} has at least one hint`);
ok(validateSite({ ...site, lessons: [] }).length > 0, 'a site with no lessons is refused');
const dup = structuredClone(site); dup.lessons[1].id = dup.lessons[0].id;
ok(validateSite(dup).some(p => p.includes('used twice')), 'a repeated lesson id is refused');
const badpanel = structuredClone(site); badpanel.lessons[0].exercises[0].panel.type = 'magic';
ok(validateSite(badpanel).some(p => p.includes('panel type')), 'an unknown panel is refused');
const badjob = structuredClone(site); badjob.lessons[5].exercises[0].panel.job = 'ns3_xyz';
ok(validateSite(badjob).some(p => p.includes('panel job')), 'an unknown job is refused');
const badreq = structuredClone(site); badreq.lessons[1].exercises[0].checks[0].req = 'colour:red';
ok(validateSite(badreq).some(p => p.includes('"req"')), 'an unknown input requirement is refused');
const empty = structuredClone(site); delete empty.lessons[0].exercises[0].questions;
ok(validateSite(empty).some(p => p.includes('nothing would mark')), 'an exercise with no checks and no questions is refused');
ok(/OUTPUT_TERMS_OF_USE/.test(site.footer) && /Abramson/.test(site.footer), 'the footer carries the AF3 output terms notice and the citation');

const BANNED = /\b(importantly|notably|interestingly|indeed|crucially|simply put|of course|moreover|furthermore|hence|consequently|nevertheless|remarkable|exciting|cutting-edge|transformative|groundbreaking|novel|unprecedented)\b/i;
const BRITISH = /\b(colour\w*|centre\w*|behaviour\w*|analys(e|ed|ing)|visualis\w*|optimis\w*|recognis\w*|organis\w*)\b/i;
const prose = html => String(html).replace(/<pre[\s\S]*?<\/pre>/gi, '').replace(/<code>[\s\S]*?<\/code>/gi, '').replace(/<kbd>[\s\S]*?<\/kbd>/gi, '').replace(/<[^>]+>/g, '').replace(/&\w+;|&#\d+;/g, '');
const texts = [['site.intro', site.intro], ['site.filesIntro', site.filesIntro], ['site.install', site.install], ['site.footer', site.footer], ...site.files.map(f => [f.name, f.about])];
for (const l of site.lessons) {
  texts.push([`${l.id}.intro`, l.intro], [`${l.id}.summary`, l.summary], [`${l.id}.title`, l.title]);
  for (const e of l.exercises) {
    texts.push([`${l.id}/${e.id}.prompt`, e.prompt], [`${l.id}/${e.id}.explain`, e.explain], ...e.hints.map((h, i) => [`${l.id}/${e.id}.hint${i}`, h]), ...(e.checks || []).map((c, i) => [`${l.id}/${e.id}.check${i}`, c.say]));
    for (const q of e.questions || []) texts.push([`${l.id}/${e.id}.q`, q.ask], [`${l.id}/${e.id}.qhint`, q.hint || ''], [`${l.id}/${e.id}.qwhy`, q.why || '']);
  }
}
for (const k of ['title', 'intro', 'footer']) texts.push([`tools.${k}`, site.tools[k]]);
for (const t of site.tools.items) texts.push([`tools/${t.id}.title`, t.title], [`tools/${t.id}.summary`, t.summary]);
for (const [k, v] of texts) {
  const p = prose(v);
  ok(!/[—–]/.test(p), `${k}: no em or en dashes`);
  ok(!/;/.test(p), `${k}: no semicolons`);
  ok(!BANNED.test(p), `${k}: no banned words (${(p.match(BANNED) || [])[0]})`);
  ok(!BRITISH.test(p), `${k}: American spelling (${(p.match(BRITISH) || [])[0]})`);
}
for (const l of site.lessons) for (const e of l.exercises) for (const q of e.questions || []) ok(isRight(q, q.type === 'text' ? q.answer[0] : String(q.answer)), `${l.id}/${e.id}: the stored answer counts as right`);

// ---------------------------------------------------------------- 2. answers match the AF3 data
let nFact = 0;
for (const l of site.lessons) for (const e of l.exercises) for (const q of e.questions || []) {
  if (q.fact === undefined) continue;
  nFact++;
  let good = false;
  try { good = matches(q, facts); } catch (err) { ok(false, `${l.id}/${e.id}: ${err.message}`); continue; }
  ok(good, `${l.id}/${e.id}: "${prose(q.ask).slice(0, 60)}" answer ${JSON.stringify(q.answer)} matches the data (${JSON.stringify(answerFor(q, facts))}). Run node tools/fill_answers.mjs`);
  if (q.derive) ok(q.options.includes(answerFor(q, facts)), `${l.id}/${e.id}: the derived answer is one of the options`);
}
ok(nFact >= 25, `most answers come from the data (${nFact})`);
ok(DERIVE.iptm_band(0.85).startsWith('Above') && DERIVE.iptm_band(0.7).startsWith('0.6') && DERIVE.iptm_band(0.5).startsWith('Below') && DERIVE.iptm_band(null).startsWith('null'), 'ipTM bands follow the AF3 documentation');

// ---------------------------------------------------------------- 3. the prepared data agrees with itself
const seq = J('data/af3/ns3_atp/tokens.json').seq;
ok(seq.length === facts['seq.length'], 'the sequence length matches');
ok(seq.slice(facts['seq.walkerA_K'] - 4, facts['seq.walkerA_K'] + 1).match(/^G.GKT$/), 'the Walker A lysine number points at GxGKT');
for (const job of ['ns3_atp', 'ns3_apo', 'ns3_atp_nomsa']) {
  const s = J(`data/af3/${job}/samples.json`);
  ok(s.samples.length === 25, `${job}: 25 models`);
  const best = s.samples.reduce((a, b) => (b.ranking_score > a.ranking_score ? b : a));
  ok(best.seed === s.top[0] && best.sample === s.top[1], `${job}: the top model has the highest ranking score`);
  const csv = readFileSync(join(root, `data/files/${job}_ranking_scores.csv`), 'utf8').trim().split('\n').slice(1).map(r => r.split(',').map(Number));
  ok(csv.length === 25 && csv.every(([sd, k, sc]) => near(s.samples.find(r => r.seed === sd && r.sample === k)?.ranking_score ?? -1e9, sc, 0.0006)), `${job}: samples.json agrees with AF3's ranking_scores.csv`);
  const summ = J(`data/files/${job}_summary_confidences.json`);
  ok(near(summ.ranking_score, best.ranking_score, 0.006) && near(summ.ptm, best.ptm, 0.0006) && near(summ.ranking_score, best.ranking_score_summary, 0.0006), `${job}: the top level summary file is the top model (the summary rounds to two decimals)`);
  for (const r of s.samples) {
    const formula = (r.iptm === null ? 0.8 * 0 : 0.8 * r.iptm) + 0.2 * r.ptm + 0.5 * r.fraction_disordered - 100 * (r.has_clash || 0);
    // inputs are rounded to two decimals, so the formula can be off by up to 0.8 x 0.005 + 0.2 x 0.005 + 0.5 x 0.005
    if (r.iptm !== null) ok(near(formula, r.ranking_score, 0.0076), `${job} seed ${r.seed} sample ${r.sample}: ranking_score follows the documented formula`);
    ok(existsSync(join(root, 'data/files', r.cif)), `${job}: model file ${r.cif} exists`);
    const d = J(`data/af3/${job}/s${r.seed}_${r.sample}.json`);
    ok(Buffer.from(d.pae8, 'base64').length === d.n * d.n, `${job} s${r.seed}_${r.sample}: the PAE map is n x n`);
    ok(d.res_plddt.length === seq.length && d.res_plddt.every(v => v >= 0 && v <= 100), `${job} s${r.seed}_${r.sample}: one pLDDT per residue, 0 to 100`);
    if (job !== 'ns3_apo') ok(d.n === seq.length + d.lig_plddt.length, `${job} s${r.seed}_${r.sample}: one token per residue plus one per ATP atom`);
  }
  ok(s.chain_ids.length === (job === 'ns3_apo' ? 1 : 2), `${job}: the chain list`);
}
ok(J('data/af3/ns3_apo/samples.json').samples.every(r => r.iptm === null), 'the protein alone has no ipTM');
ok(existsSync(join(root, 'data/files/LEGALLY_BINDING_TERMS_OF_USE.txt')) && readFileSync(join(root, 'data/files/LEGALLY_BINDING_TERMS_OF_USE.txt'), 'utf8').includes('OUTPUT_TERMS_OF_USE.md'), 'the terms notice file is there');

// ---------------------------------------------------------------- 4. the input checker
const good = { name: 'ns3_atp', modelSeeds: [1, 2, 3, 4, 5], sequences: [{ protein: { id: 'A', sequence: seq } }, { ligand: { id: 'B', ccdCodes: ['ATP'] } }], dialect: 'alphafold3', version: 4 };
let c = checkInput(JSON.stringify(good));
ok(c.ok && c.models === 25, 'a correct input passes and makes 25 models');
ok(meets(c, 'protein', seq) && meets(c, 'ligand:ATP') && meets(c, 'seeds:5') && meets(c, 'chains:2') && meets(c, 'name:ns3_atp'), 'every requirement is met by the real input');
const bad = (patch, what) => { const d = structuredClone(good); patch(d); ok(!checkInput(JSON.stringify(d)).ok, what); };
bad(d => { delete d.dialect; }, 'no dialect is refused');
bad(d => { d.version = 7; }, 'an unknown version is refused');
bad(d => { d.modelSeeds = []; }, 'no seeds is refused');
bad(d => { d.sequences[0].protein.id = 'a'; }, 'a lower case chain id is refused');
bad(d => { d.sequences[1].ligand.id = 'A'; }, 'a repeated chain id is refused');
bad(d => { d.sequences[1].ligand.smiles = 'CCO'; }, 'ccdCodes and smiles together are refused');
bad(d => { d.sequences[0].protein.sequence = 'GGVLW DTPS'; }, 'spaces in a sequence are refused');
ok(!checkInput('{"name": ').ok, 'broken JSON is refused');
const live = J('data/files/ns3_atp_input.json');
ok(checkInput(JSON.stringify(live)).ok, 'the input that really ran passes the checker');
for (const l of site.lessons) for (const e of l.exercises) if (e.panel.type === 'builder') ok(!checkInput(e.panel.start.replaceAll('{{SEQ}}', seq)).ok || !(e.checks || []).every(ch => ch.type !== 'input' || meets(checkInput(e.panel.start.replaceAll('{{SEQ}}', seq)), ch.req, seq)), `${l.id}/${e.id}: the starting JSON does not already pass`);

// ---------------------------------------------------------------- 5. checks, server and Pages
const ctx = { state: { input: c, target: seq }, events: [{ name: 'color', value: 'domain' }] };
ok(checkState(ctx, [{ type: 'input', req: 'ligand:ATP', say: 'x' }, { type: 'event', name: 'color', with: 'domain', say: 'y' }]).every(r => r.ok), 'input and event checks pass when met');
ok(!checkState(ctx, [{ type: 'event', name: 'color', with: 'plddt', say: 'y' }])[0].ok, 'an event check fails when the value differs');

const tmp = mkdtempSync(join(tmpdir(), 'foldlab-'));
mkdirSync(join(tmp, 'data'), { recursive: true });
writeFileSync(join(tmp, 'data/lessons.json'), JSON.stringify(site));
let r = await saveLessons(tmp, JSON.stringify(site));
ok(r.status === 200 && r.out.ok, 'the server saves valid lessons');
ok(readdirSync(join(tmp, 'data/backups')).length === 1, 'and keeps a backup of the old file');
r = await saveLessons(tmp, '{"title": 1}');
ok(r.status === 400, 'the server refuses lessons that fail validation');
rmSync(tmp, { recursive: true, force: true });

// The practice tools. Their exercises are tested in tests/practice/.
{
  const { tools, ...without } = site;
  ok(validateSite(without).some(p => p.startsWith('Tools:')), 'a site without the tools section is refused, so an old dashboard tab cannot drop it');
  ok(validateSite({ ...site, tools: { ...tools, items: [{ id: 'Bad Id' }] } }).length > 1, 'a bad tool card is refused');
  ok(!/linux[- ]practice/i.test(JSON.stringify(tools)), 'the tools section does not name or link to Linux Practice');
  const { isOpen, toolCards } = await import('../js/tools.js');
  const day = new Date(2027, 1, 26);
  ok(isOpen({}, day) && !isOpen({ available: false }, day) && isOpen({ available: false, opens: '2027-02-26' }, day) && !isOpen({ available: false, opens: '2027-02-27' }, day), 'a tool opens and closes like a Linux Practice track');
  const card = { id: 'x', name: 'X', title: 'X', summary: '', all: 10, n: 10, open: true };
  ok(toolCards([card]).includes('10/10') && toolCards([card]).includes('done') && !toolCards([{ ...card, open: false }]).includes('href'), 'cards show the count, and a closed tool has no link');
  // Fold Lab stands on its own: nothing it ships loads, links to or names Linux Practice.
  const shipped = dir => readdirSync(join(root, dir), { recursive: true }).map(f => join(dir, String(f))).filter(f => /\.(js|json|css|html)$/.test(f));
  for (const f of ['index.html', 'lesson.html', 'tool.html', 'admin.html', 'data/lessons.json', ...shipped('js'), ...shipped('css'), ...shipped('practice')]) {
    ok(!/linux[-_ ]practice/i.test(readFileSync(join(root, f), 'utf8')), `${f} does not refer to Linux Practice`);
  }
}

const srv = createServer(handler(root)).listen(0, '127.0.0.1');
await new Promise(res => srv.once('listening', res));
const base = `http://127.0.0.1:${srv.address().port}`;
let res = await fetch(base + '/');
ok(res.ok && (await res.text()).includes('Fold Lab'), 'the home page is served');
res = await fetch(base + '/data/files/ns3_atp_model.cif');
ok(res.ok && res.headers.get('content-type').startsWith('text/plain'), 'the mmCIF is served as text');
res = await fetch(base + '/..%2fpackage.json');
ok(res.status === 403 || res.status === 404, 'paths outside the folder are refused');
res = await fetch(base + '/linux-practice/index.html');
ok(res.status === 404, 'nothing beside this folder is served');
res = await fetch(base + '/practice/index.html');
ok(res.ok, 'the practice terminal is served');
srv.close();

if (spawnSync('bash', ['--version']).status === 0) {
  const out = mkdtempSync(join(tmpdir(), 'foldlab-site-'));
  execFileSync('bash', [join(root, 'tools/build_pages.sh'), out], { env: { ...process.env, NOINDEX: '1' } });
  ok(!existsSync(join(out, 'admin.html')) && !existsSync(join(out, 'js/admin.js')) && !existsSync(join(out, 'serve.mjs')), 'the Pages build leaves out the dashboard and the server');
  ok(existsSync(join(out, 'js/fold/panels.js')) && existsSync(join(out, 'vendor/3Dmol-min.js')), 'it includes the panels and 3Dmol.js');
  ok(existsSync(join(out, 'data/files/ns3_atp_model.cif')) && existsSync(join(out, 'data/af3/ns3_atp/samples.json')) && existsSync(join(out, 'data/files/LEGALLY_BINDING_TERMS_OF_USE.txt')), 'it includes the AF3 data and the terms notice');
  ok(existsSync(join(out, 'tool.html')) && existsSync(join(out, 'js/tool.js')) && existsSync(join(out, 'js/tools.js')), 'it includes the tool pages');
  for (const f of ['index.html', 'js/app.js', 'engine/shell.js', 'css/practice.css', 'scenarios/tracks.json', 'tutorials/boltz.json']) ok(existsSync(join(out, 'practice', f)), `it includes practice/${f}`);
  ok(!existsSync(join(out, 'practice/admin.html')) && !existsSync(join(out, 'practice/js/admin.js')) && !existsSync(join(out, 'practice/js/admin-core.js')) && !existsSync(join(out, 'practice/css/admin.css')) && !existsSync(join(out, 'tools')), 'it leaves out the exercise editor');
  ok(!existsSync(join(out, 'data/facts.json')), 'it leaves out facts.json (the answers)');
  ok(readFileSync(join(out, 'lesson.html'), 'utf8').includes('noindex'), 'NOINDEX=1 adds the noindex tag');
  rmSync(out, { recursive: true, force: true });
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
