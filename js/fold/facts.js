// Answers that come from the AF3 data. A question in data/lessons.json can carry
//   "fact": "ns3_atp.top.iptm"                       a number from data/facts.json
//   "fact": ["a", "b"], "derive": "higher_domain"    a choice worked out from one or more facts
// tools/fill_answers.mjs writes the answers from data/facts.json, and the tests check that every
// stored answer still matches the data. So when the runs are redone, the answers follow.
export const DERIVE = {
  // the AF3 documentation's ipTM bands
  iptm_band: v => (v === null ? 'null, because there is only one chain' : v > 0.8 ? 'Above 0.8, a confident interface' : v >= 0.6 ? '0.6 to 0.8, the gray zone' : 'Below 0.6, likely wrong'),
  ptm_fold: v => (v > 0.5 ? 'Yes, above 0.5' : 'No, 0.5 or below'),
  higher_domain: (prot, hel) => (Math.abs(prot - hel) < 1 ? 'About the same' : prot > hel ? 'Protease' : 'Helicase'),
  // a rule of thumb for this course, not an AF3 cutoff
  pae_confident: v => (v < 5 ? 'Confident, under 5 A' : v < 10 ? 'Fairly confident, 5 to 10 A' : 'Not confident, 10 A or more'),
  in_list: (n, list) => (list.includes(n) ? 'Yes' : 'No'),
  more_or_less: (a, b) => (a > b ? 'Higher' : a < b ? 'Lower' : 'The same'),
  clash: v => (v ? 'Yes' : 'No')
};

export function answerFor(q, facts) {
  const keys = Array.isArray(q.fact) ? q.fact : [q.fact];
  const vals = keys.map(k => facts[k]);
  if (vals.some(v => v === undefined)) throw new Error(`facts.json has no ${keys.filter((k, i) => vals[i] === undefined).join(', ')}`);
  if (q.derive) {
    const f = DERIVE[q.derive];
    if (!f) throw new Error(`unknown derive "${q.derive}"`);
    return f(...vals);
  }
  if (q.type === 'text') return [String(vals[0])];
  return vals[0];
}

export function matches(q, facts) {
  const want = answerFor(q, facts);
  if (q.type === 'number') return Math.abs(Number(q.answer) - Number(want)) <= (Number(q.tol) || 0) + 1e-9;
  if (q.type === 'text') return (Array.isArray(q.answer) ? q.answer : [q.answer]).includes(String(want[0]));
  return q.answer === want;
}
