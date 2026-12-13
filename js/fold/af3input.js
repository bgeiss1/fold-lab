// A teaching validator for the "write the input" lesson. It checks the most common mistakes in an
// AlphaFold3 input JSON. It is NOT the full parser in run_alphafold.py, so passing here does not
// promise AF3 will accept every detail. The rules follow docs/input.md in the AlphaFold3 repository (read 2026-12-13): the
// alphafold3 dialect, version 1 to 4, at least one integer seed, and entities that are protein,
// rna, dna or ligand with unique upper case chain ids. A ligand needs ccdCodes or smiles, not both.
export const SAMPLES_PER_SEED = 5;

export function checkInput(text) {
  const problems = [];
  let d;
  try { d = JSON.parse(text); } catch (e) { return { ok: false, problems: [`This is not valid JSON yet: ${e.message}`], data: null }; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, problems: ['The input must be one JSON object, inside { }.'], data: null };
  if (typeof d.name !== 'string' || !d.name.trim()) problems.push('"name" is missing. AF3 names the output folder after it.');
  if (d.dialect !== 'alphafold3') problems.push('"dialect" must be "alphafold3".');
  if (![1, 2, 3, 4].includes(d.version)) problems.push('"version" must be a number from 1 to 4.');
  if (!Array.isArray(d.modelSeeds) || !d.modelSeeds.length) problems.push('"modelSeeds" must be a list with at least one seed, for example [1].');
  else if (!d.modelSeeds.every(s => Number.isInteger(s) && s >= 0)) problems.push('Every seed in "modelSeeds" must be a whole number.');
  else if (new Set(d.modelSeeds).size !== d.modelSeeds.length) problems.push('A seed is listed twice in "modelSeeds".');
  const ids = [];
  const entities = [];
  if (!Array.isArray(d.sequences) || !d.sequences.length) problems.push('"sequences" must be a list with at least one entity.');
  else d.sequences.forEach((s, i) => {
    const kinds = Object.keys(s || {});
    if (kinds.length !== 1 || !['protein', 'rna', 'dna', 'ligand'].includes(kinds[0])) { problems.push(`Entity ${i + 1} must be exactly one of protein, rna, dna or ligand.`); return; }
    const kind = kinds[0], e = s[kind];
    if (!e || typeof e !== 'object' || Array.isArray(e)) { problems.push(`Entity ${i + 1} (${kind}) must be an object inside { }, with an "id".`); return; }
    const eid = Array.isArray(e.id) ? e.id : [e.id];
    if (!eid.length || !eid.every(x => typeof x === 'string' && /^[A-Z]+$/.test(x))) problems.push(`Entity ${i + 1} (${kind}) needs an "id" of upper case letters, such as "A".`);
    ids.push(...eid);
    if (kind === 'ligand') {
      const hasC = Array.isArray(e.ccdCodes) && e.ccdCodes.length, hasS = typeof e.smiles === 'string' && e.smiles;
      if (hasC && hasS) problems.push(`Ligand ${eid.join(',')} has both "ccdCodes" and "smiles". Give one of them.`);
      if (!hasC && !hasS) problems.push(`Ligand ${eid.join(',')} needs "ccdCodes" (such as ["ATP"]) or "smiles".`);
      if (hasC && !e.ccdCodes.every(c => typeof c === 'string' && c === c.toUpperCase() && c.trim())) problems.push(`Ligand ${eid.join(',')}: CCD codes are upper case, such as "ATP".`);
      entities.push({ kind, ids: eid, ccd: hasC ? e.ccdCodes : null, smiles: hasS ? e.smiles : null });
    } else {
      if (typeof e.sequence !== 'string' || !e.sequence) problems.push(`Entity ${eid.join(',')} (${kind}) needs a "sequence".`);
      else {
        const alpha = kind === 'protein' ? /^[ACDEFGHIKLMNPQRSTVWYX]+$/ : kind === 'dna' ? /^[ACGTN]+$/ : /^[ACGUN]+$/;
        if (!alpha.test(e.sequence)) problems.push(`Entity ${eid.join(',')}: the ${kind} sequence has letters that are not allowed, or spaces and line breaks. Paste it as one line of upper case letters.`);
      }
      for (const [a, b] of [['unpairedMsa', 'unpairedMsaPath'], ['pairedMsa', 'pairedMsaPath']]) {
        if (e[a] !== undefined && e[b] !== undefined) problems.push(`Entity ${eid.join(',')}: give "${a}" or "${b}", not both.`);
      }
      entities.push({ kind, ids: eid, sequence: e.sequence });
    }
  });
  const dupe = ids.find((x, i) => ids.indexOf(x) !== i);
  if (dupe) problems.push(`Chain id "${dupe}" is used twice. Every chain needs its own letter.`);
  const seeds = Array.isArray(d.modelSeeds) ? d.modelSeeds.length : 0;
  return { ok: problems.length === 0, problems, data: d, entities, seeds, models: seeds * SAMPLES_PER_SEED };
}

// Requirements an exercise can ask of the input, each shown as a line that ticks off.
//   "valid", "protein:<sequence key>", "ligand:ATP", "seeds:3", "chains:2", "name:ns3_atp"
export function meets(res, req, target) {
  if (!res?.data) return false;
  const [k, v] = req.split(':');
  if (k === 'valid') return res.ok;
  if (k === 'protein') return res.entities.some(e => e.kind === 'protein' && e.sequence === target);
  if (k === 'ligand') return res.entities.some(e => e.kind === 'ligand' && e.ccd?.includes(v));
  if (k === 'seeds') return res.seeds === Number(v);
  if (k === 'chains') return res.entities.reduce((n, e) => n + e.ids.length, 0) === Number(v);
  if (k === 'name') return res.data.name === v;
  return false;
}
export const REQ_TYPES = ['valid', 'protein', 'ligand', 'seeds', 'chains', 'name'];
