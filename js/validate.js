// Checks the shape of data/lessons.json. Used by the dashboard before saving, by serve.mjs
// before writing the file, and by the tests, so a broken lessons file never reaches students.
import { checkQuestion } from './questions.js';
import { PANELS, CHECK_TYPES } from './fold/panels.js';
import { REQ_TYPES } from './fold/af3input.js';

const ID = /^[a-z0-9][a-z0-9-]*$/;
export const JOBS = ['ns3_atp', 'ns3_apo', 'ns3_atp_nomsa'];

export function validateSite(site) {
  const out = [];
  if (!site || typeof site !== 'object' || Array.isArray(site)) return ['The file is not a JSON object.'];
  for (const k of ['title', 'subtitle', 'intro', 'filesIntro', 'install', 'footer']) if (typeof site[k] !== 'string') out.push(`Site: "${k}" must be text.`);
  const names = new Set();
  if (!Array.isArray(site.files)) out.push('Site: "files" must be a list.');
  else site.files.forEach((f, i) => {
    if (!f || typeof f.name !== 'string' || !/^[\w.-]+$/.test(f.name)) out.push(`File ${i + 1}: the name must be a plain file name like ns3_atp_model.cif.`);
    else names.add(f.name);
    if (typeof f?.about !== 'string') out.push(`File ${f?.name || i + 1}: "about" must be text.`);
  });
  const t = site.tools;
  if (!t || typeof t !== 'object') out.push('Tools: the "Run the tools yourself" section is missing. Reload the dashboard to get it back.');
  else {
    for (const k of ['title', 'intro', 'footer']) if (typeof t[k] !== 'string') out.push(`Tools: "${k}" must be text.`);
    if (!Array.isArray(t.items)) out.push('Tools: "items" must be a list.');
    else t.items.forEach((x, i) => {
      if (!ID.test(x?.id || '')) out.push(`Tool ${i + 1}: the id must be one in practice/scenarios/tracks.json, such as boltz.`);
      for (const k of ['name', 'title', 'summary']) if (typeof x?.[k] !== 'string') out.push(`Tool ${i + 1}: "${k}" must be text.`);
    });
  }
  if (!Array.isArray(site.lessons) || !site.lessons.length) return [...out, 'Site: "lessons" must be a list with at least one lesson.'];
  const lessonIds = new Set();
  site.lessons.forEach((l, li) => {
    const where = `Lesson ${li + 1}${l && l.title ? ` (${l.title})` : ''}`;
    if (!l || typeof l !== 'object') { out.push(`${where}: not an object.`); return; }
    if (!ID.test(l.id || '')) out.push(`${where}: the id must be lower case letters, numbers and dashes.`);
    else if (lessonIds.has(l.id)) out.push(`${where}: the id "${l.id}" is used twice.`);
    lessonIds.add(l.id);
    for (const k of ['title', 'summary', 'intro']) if (typeof l[k] !== 'string') out.push(`${where}: "${k}" must be text.`);
    if (!Array.isArray(l.exercises) || !l.exercises.length) { out.push(`${where}: "exercises" must be a list with at least one exercise.`); return; }
    const exIds = new Set();
    l.exercises.forEach((e, ei) => {
      const w = `${where}, exercise ${ei + 1}${e && e.title ? ` (${e.title})` : ''}`;
      if (!e || typeof e !== 'object') { out.push(`${w}: not an object.`); return; }
      if (!ID.test(e.id || '')) out.push(`${w}: the id must be lower case letters, numbers and dashes.`);
      else if (exIds.has(e.id)) out.push(`${w}: the id "${e.id}" is used twice in this lesson.`);
      exIds.add(e.id);
      for (const k of ['title', 'prompt', 'explain']) if (typeof e[k] !== 'string') out.push(`${w}: "${k}" must be text.`);
      if (!Array.isArray(e.hints) || e.hints.some(h => typeof h !== 'string')) out.push(`${w}: "hints" must be a list of text.`);
      const p = e.panel;
      if (!p || typeof p !== 'object' || Array.isArray(p)) out.push(`${w}: "panel" must be an object such as {"type": "pae"}.`);
      else {
        if (!PANELS.includes(p.type)) out.push(`${w}: the panel type must be one of ${PANELS.join(', ')}.`);
        if (p.job !== undefined && !JOBS.includes(p.job)) out.push(`${w}: the panel job must be one of ${JOBS.join(', ')}.`);
        if (p.sample !== undefined && p.sample !== 'top' && !(Array.isArray(p.sample) && p.sample.length === 2 && p.sample.every(Number.isInteger))) out.push(`${w}: the panel sample must be "top" or [seed, sample], such as [2, 4].`);
        if (p.mode !== undefined && !['plddt', 'chain', 'domain', 'rainbow'].includes(p.mode)) out.push(`${w}: the panel mode must be plddt, chain, domain or rainbow.`);
      }
      if (e.checks !== undefined && !Array.isArray(e.checks)) out.push(`${w}: "checks" must be a list.`);
      else (e.checks || []).forEach((c, ci) => {
        if (!CHECK_TYPES.includes(c?.type)) out.push(`${w}, check ${ci + 1}: the type must be one of ${CHECK_TYPES.join(', ')}.`);
        if (typeof c?.say !== 'string' || !c.say.trim()) out.push(`${w}, check ${ci + 1}: "say" must tell the student what to do.`);
        if (c?.type === 'input' && !REQ_TYPES.includes(String(c.req || '').split(':')[0])) out.push(`${w}, check ${ci + 1}: "req" must start with one of ${REQ_TYPES.join(', ')}.`);
        if (c?.type === 'event' && typeof c.name !== 'string') out.push(`${w}, check ${ci + 1}: an event check needs a "name".`);
      });
      if (!(e.checks || []).length && !(e.questions || []).length) out.push(`${w}: give at least one check or question, or nothing would mark the exercise done.`);
      if (e.questions !== undefined) {
        if (!Array.isArray(e.questions)) out.push(`${w}: "questions" must be a list.`);
        else e.questions.forEach((q, qi) => out.push(...checkQuestion(q, `${w}, question ${qi + 1}`)));
      }
    });
  });
  return out;
}
