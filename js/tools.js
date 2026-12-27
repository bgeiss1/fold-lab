// The "Run the tools yourself" exercises: Boltz-2, Chai-1 and ProteinMPNN. They need a practice
// terminal, which lives in practice/, and tool.html shows them in a frame.
import { esc } from './site.js';

export const PRACTICE = 'practice/';
const STORE = 'fold-lab-tools:v1'; // written by practice/js/app.js

function saved() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
}

// Open, closed, or open from a date (set in the exercise editor). The same rule as trackOpen in
// practice/engine/tutorial.js.
export function isOpen(track, today = new Date()) {
  if (track.available !== false) return true;
  if (!track.opens) return false;
  const two = n => String(n).padStart(2, '0');
  return `${today.getFullYear()}-${two(today.getMonth() + 1)}-${two(today.getDate())}` >= track.opens;
}

// Each tool with its number of exercises, how many are done, and whether it is open. If the
// list cannot be read, the cards still show, without a count.
export async function loadTools(site) {
  let tracks = [];
  try { tracks = (await (await fetch(`${PRACTICE}scenarios/tracks.json`, { cache: 'no-cache' })).json()).tracks; } catch { /* no counts */ }
  const done = saved().done || {};
  return site.tools.items.map(t => {
    const track = tracks.find(x => x.id === t.id);
    const ids = (track?.scenarios || []).map(p => p.replace('/', '-'));
    return { ...t, all: ids.length, n: ids.filter(id => done[id]).length, open: !track || isOpen(track), opens: track?.opens };
  });
}

export function toolCards(tools) {
  return tools.map((t, i) => {
    const body = `<span class="num">${i + 1}</span><span class="body"><b>${esc(t.title)}</b><span class="muted">${esc(t.summary)}</span></span>`;
    if (!t.open) return `<li class="lesson-card later"><div>${body}<span class="count">${t.opens ? `Opens ${esc(t.opens)}` : 'Not open yet'}</span></div></li>`;
    return `<li class="lesson-card${t.all && t.n === t.all ? ' done' : ''}"><a href="tool.html?t=${esc(t.id)}">${body}<span class="count">${t.all ? `${t.n}/${t.all}` : ''}</span></a></li>`;
  }).join('');
}

// Marks finished tools green in the bar at the top, like finished lessons.
export async function tickBar(site) {
  for (const t of await loadTools(site)) {
    document.querySelector(`.lessonbar [data-tool="${t.id}"]`)?.classList.toggle('done', t.all > 0 && t.n === t.all);
  }
}

// "Clear my progress" forgets these exercises too.
export function clearTools(site) {
  const p = saved();
  const mine = key => site.tools.items.some(t => key.startsWith(`${t.id}-`) || key.startsWith(`${t.id}/`));
  for (const part of ['done', 'lessons']) for (const key of Object.keys(p[part] || {})) if (mine(key)) delete p[part][key];
  try { localStorage.setItem(STORE, JSON.stringify(p)); } catch { /* private window: nothing was kept */ }
}
