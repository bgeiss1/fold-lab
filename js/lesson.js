// One lesson page: the task and its questions on the left, a panel of real AlphaFold3 results on
// the right. An exercise is done when every check ticks and every question is answered right.
import { $, esc, loadLessons, header, progress, exId } from './site.js';
import { isRight } from './questions.js';
import { mountPanel, checkState } from './fold/panels.js';

const site = await loadLessons();
const params = new URLSearchParams(location.search);
const lesson = site.lessons.find(l => l.id === params.get('l')) || site.lessons[0];
const li = site.lessons.indexOf(lesson);
header(site, lesson.id);
document.title = `${lesson.title} · ${site.title}`;
$('lesson-num').textContent = `Lesson ${li + 1} of ${site.lessons.length}`;
$('lesson-title').textContent = lesson.title;
$('lesson-intro').innerHTML = lesson.intro;
if (!progress.get(`${lesson.id}/_read`).done) $('reading').open = true;
$('reading').addEventListener('toggle', () => progress.set(`${lesson.id}/_read`, { done: true }));

let exIndex = Math.max(0, lesson.exercises.findIndex(e => e.id === params.get('e')));
let ex = null, hintsShown = 0, recorded = false, panel = null, ctx = null, showToken = 0;

function tabs() {
  $('ex-tabs').innerHTML = lesson.exercises.map((e, i) => {
    const d = progress.get(exId(lesson, e)).done;
    return `<a href="?l=${esc(lesson.id)}&e=${esc(e.id)}" role="tab" aria-selected="${i === exIndex}" class="${d ? 'done' : ''}" data-i="${i}"><span class="n">${d ? '✓' : i + 1}</span>${esc(e.title)}</a>`;
  }).join('');
  $('ex-tabs').querySelectorAll('a').forEach(a => a.onclick = ev => { ev.preventDefault(); show(+a.dataset.i); });
}

async function show(i) {
  exIndex = i;
  ex = lesson.exercises[i];
  history.replaceState(null, '', `?l=${lesson.id}&e=${ex.id}`);
  tabs();
  hintsShown = 0;
  recorded = !!progress.get(exId(lesson, ex)).done;
  $('ex-kind').textContent = `Exercise ${i + 1} of ${lesson.exercises.length}`;
  $('ex-title').textContent = ex.title;
  $('ex-prompt').innerHTML = ex.prompt;
  $('hints').innerHTML = '';
  $('hint-btn').disabled = !ex.hints?.length;
  $('solution').hidden = true;
  $('solution').innerHTML = ex.explain || '';
  $('sol-btn').hidden = !ex.explain;
  drawQuestions();
  panel?.destroy?.();
  panel = null;
  // Each exercise gets its own ctx and its own box. A panel that is still loading when the student
  // moves on keeps writing into its old, detached box and its old ctx, so it cannot touch this one.
  const my = ++showToken;
  const c = { state: {}, events: [], changed: () => { if (ctx === c) scheduleCheck(); } };
  c.event = (name, value) => { c.events.push({ name, value }); if (ctx === c) scheduleCheck(); };
  ctx = c;
  window.fold = c; // handy in the browser console, and for the page tests
  const box = document.createElement('div');
  $('panel').replaceChildren(box);
  $('status').hidden = false;
  $('status').textContent = 'Loading the AlphaFold3 results...';
  try {
    const p = await mountPanel(box, ex.panel, c);
    if (my !== showToken) { p?.destroy?.(); return; }
    panel = p;
    $('status').hidden = true;
  } catch (e) {
    if (my !== showToken) return;
    $('status').textContent = `Could not load this exercise: ${e.message}`;
  }
  runChecks();
}

let pending = false;
function scheduleCheck() {
  if (pending) return;
  pending = true;
  setTimeout(() => { pending = false; runChecks(); }, 120);
}

const answers = () => progress.get(exId(lesson, ex)).answers || {};

function runChecks() {
  if (!ex || !ctx) return;
  const res = checkState(ctx, ex.checks || []);
  $('checks').parentElement.hidden = !res.length;
  $('checks').innerHTML = res.map(r => `<li class="${r.ok ? 'ok' : 'no'}"><span class="mark" aria-hidden="true">${r.ok ? '✓' : '○'}</span><span>${r.say}<span class="sr-only">${r.ok ? ' (done)' : ' (not yet)'}</span></span></li>`).join('');
  const qs = ex.questions || [];
  const a = answers();
  const allQ = qs.every((q, k) => isRight(q, a[k]));
  const allC = res.every(r => r.ok);
  if (allC && allQ && !recorded) {
    recorded = true;
    progress.set(exId(lesson, ex), { done: true });
    tabs();
    header(site, lesson.id);
  }
  $('done-msg').hidden = !recorded;
  $('done-msg').textContent = recorded ? (allC && allQ ? 'Done. Every answer is in.' : 'You finished this exercise earlier.') : '';
  const next = lesson.exercises[exIndex + 1], nextLesson = site.lessons[li + 1];
  const link = $('next-ex');
  link.hidden = !recorded;
  if (next) { link.textContent = `Next: ${next.title} ▸`; link.href = `?l=${lesson.id}&e=${next.id}`; link.onclick = ev => { ev.preventDefault(); show(exIndex + 1); }; }
  else if (nextLesson) { link.textContent = `Next lesson: ${nextLesson.title} ▸`; link.href = `lesson.html?l=${nextLesson.id}`; link.onclick = null; }
  else { link.textContent = 'Back to all lessons'; link.href = 'index.html'; link.onclick = null; }
}

function drawQuestions() {
  const qs = ex.questions || [];
  const box = $('questions');
  box.hidden = !qs.length;
  if (!qs.length) { box.innerHTML = ''; return; }
  const a = answers();
  box.innerHTML = '<p class="label">Answer these</p>' + qs.map((q, k) => {
    const id = `q${k}`;
    let input;
    if (q.type === 'choice') input = `<div class="q-opts" role="radiogroup">${q.options.map(o => `<label class="q-opt"><input type="radio" name="${id}" value="${esc(o)}"${a[k] === o ? ' checked' : ''}> ${esc(o)}</label>`).join('')}</div>`;
    else input = `<input class="q-input" id="${id}" type="text" inputmode="${q.type === 'number' ? 'decimal' : 'text'}" value="${esc(a[k] ?? '')}" autocomplete="off" spellcheck="false">`;
    return `<div class="q" data-k="${k}"><label class="q-ask" for="${id}">${q.ask}</label>${input}<p class="q-res" aria-live="polite"></p></div>`;
  }).join('');
  const judge = (k, val, showIt) => {
    const q = qs[k];
    const cur = answers();
    cur[k] = val;
    progress.set(exId(lesson, ex), { answers: cur });
    const res = box.querySelector(`.q[data-k="${k}"] .q-res`);
    if (!showIt || val === '' || val === undefined) { res.className = 'q-res'; res.innerHTML = ''; }
    else if (isRight(q, val)) { res.className = 'q-res ok'; res.innerHTML = `Right.${q.why ? `<small>${q.why}</small>` : ''}`; }
    else { res.className = 'q-res no'; res.innerHTML = `Not yet.${q.hint ? `<small>${q.hint}</small>` : ''}`; }
    runChecks();
  };
  box.querySelectorAll('.q').forEach(div => {
    const k = +div.dataset.k;
    div.querySelectorAll('input[type=radio]').forEach(r => r.onchange = () => judge(k, r.value, true));
    const t = div.querySelector('.q-input');
    if (t) { t.onchange = () => judge(k, t.value.trim(), true); t.onkeydown = e => { if (e.key === 'Enter') judge(k, t.value.trim(), true); }; }
    if (a[k] !== undefined && a[k] !== '') judge(k, a[k], true);
  });
}

$('hint-btn').onclick = () => {
  if (!ex?.hints?.length) return;
  if (hintsShown < ex.hints.length) $('hints').insertAdjacentHTML('beforeend', `<li>${ex.hints[hintsShown++]}</li>`);
  $('hint-btn').disabled = hintsShown >= ex.hints.length;
};
$('sol-btn').onclick = () => { $('solution').hidden = !$('solution').hidden; };

await show(exIndex);
