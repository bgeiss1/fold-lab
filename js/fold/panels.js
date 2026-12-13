// The work area beside each exercise. An exercise names one panel in data/lessons.json, for example
//   "panel": { "type": "pae", "job": "ns3_atp", "sample": "top" }
// and the panel draws real AF3 results from data/. Panels report what the student did through
// ctx.changed(), so lesson.js can tick the checks.
import { esc } from '../site.js';
import * as D from './data.js';
import { FoldViewer, legend, plddtColor } from './viewer.js';
import { plddtPlot, paeMap } from './plots.js';
import { checkInput, meets } from './af3input.js';

export const PANELS = ['sequence', 'builder', 'msa', 'run', 'files', 'structure', 'plddt', 'pae', 'summary', 'ranking', 'ligand'];

// What every field of summary_confidences.json means, in the words the lessons use.
export const FIELD_HELP = {
  ptm: 'Predicted TM-score for the whole structure, 0 to 1. Above 0.5 means the overall fold is probably right.',
  iptm: 'Interface pTM for every interface in the structure, 0 to 1. Above 0.8 is confident, below 0.6 is likely wrong, and between is a gray zone. It is null when there is only one chain.',
  ranking_score: 'The number AF3 sorts its models by: 0.8 x ipTM + 0.2 x pTM + 0.5 x fraction_disordered minus 100 if has_clash. With one chain ipTM is null, so AF3 uses pTM in place of the whole 0.8 x ipTM + 0.2 x pTM term. Use it to rank, not to judge quality.',
  fraction_disordered: 'Fraction of protein residues AF3 calls disordered, 0 to 1. It is estimated from how exposed each residue is in the model (relative solvent accessibility averaged over 25 residues). It is not measured disorder, and it is not the fraction with low pLDDT.',
  has_clash: 'true if any protein, RNA or DNA chain has more than 100 clashing atoms or more than half its atoms clashing (atoms closer than 1.1 A, ignoring residue neighbors). Ligands are not checked. A clash knocks 100 off the ranking score. false only means no chain crossed that threshold, not that the model has no bad contacts.',
  num_recycles: 'How many times the trunk of the network went round before the structure module.',
  chain_ptm: 'pTM for each chain on its own. One number per chain, in the order of chain_ids.',
  chain_iptm: 'For each chain, the average interface confidence between it and every other chain. Useful for a ligand when you care where it binds.',
  chain_pair_iptm: 'A chains x chains table. Off the diagonal, ipTM for that pair of chains. On the diagonal, pTM of that chain alone.',
  chain_pair_pae_min: 'A chains x chains table. The lowest PAE with rows from chain i and columns from chain j, in A. It is an error, not a distance. AF3 reports that low values correlate with the two chains interacting.'
};

const viewerBox = (id, h = 420) => `<div class="viewer" id="${id}" style="height:${h}px"></div>`;
const modeBar = (cur, modes = ['plddt', 'chain', 'domain', 'rainbow']) => `<div class="seg" role="group" aria-label="Color by">${modes.map(m => `<button type="button" class="btn small${m === cur ? ' on' : ''}" data-mode="${m}">${{ plddt: 'pLDDT', chain: 'Chain', domain: 'Domain', rainbow: 'Rainbow' }[m]}</button>`).join('')}</div>`;

async function sampleSelect(job, row, id = 'sample-pick') {
  const s = await D.samples(job);
  return `<label class="small">Model <select id="${id}">${s.samples.map(r => `<option value="${r.seed},${r.sample}"${r === row || (r.seed === row.seed && r.sample === row.sample) ? ' selected' : ''}>${esc(D.sampleName(r))}, ranking ${r.ranking_score.toFixed(3)}${r.seed === s.top[0] && r.sample === s.top[1] ? ' (top)' : ''}</option>`).join('')}</select></label>`;
}
const jobSelect = (job, id = 'job-pick') => `<label class="small">Run <select id="${id}">${Object.entries(D.JOBS).map(([k, v]) => `<option value="${k}"${k === job ? ' selected' : ''}>${esc(v.label)} (${k})</option>`).join('')}</select></label>`;

// ------------------------------------------------------------------ the panels
const builders = {
  async sequence(el, cfg, ctx) {
    const t = await D.tokens('ns3_atp');
    const seq = t.seq;
    el.innerHTML = `<div class="card panel-card"><div class="bar"><label class="small">Find a motif <input id="motif" class="q-input" placeholder="for example GAGKT or G.GKT" spellcheck="false"></label><span class="small mono" id="motif-out"></span></div>
      <div class="seq mono" id="seq"></div><p class="small muted">Shaded: ${D.DOMAINS.map(d => `${d.name} ${d.from} to ${d.to}`).join(', ')}. Hover a letter for its number.</p></div>`;
    const draw = (hits = []) => {
      const on = new Set(); hits.forEach(([a, b]) => { for (let i = a; i < b; i++) on.add(i); });
      let h = '';
      for (let i = 0; i < seq.length; i += 10) {
        if (i % 60 === 0) h += `${i ? '</div>' : ''}<div class="seq-row"><span class="seq-n">${i + 1}</span>`;
        h += `<span class="seq-b">${[...seq.slice(i, i + 10)].map((c, k) => `<span title="${c}${i + k + 1}" class="${D.domainOf(i + k + 1).toLowerCase()}${on.has(i + k) ? ' hit' : ''}">${c}</span>`).join('')}</span>`;
      }
      el.querySelector('#seq').innerHTML = h + '</div>';
    };
    draw();
    el.querySelector('#motif').addEventListener('input', e => {
      const v = e.target.value.trim().toUpperCase();
      let hits = [];
      try { if (v) for (const m of seq.matchAll(new RegExp(v, 'g'))) hits.push([m.index, m.index + m[0].length]); } catch { /* half typed pattern */ }
      el.querySelector('#motif-out').textContent = v ? (hits.length ? `${hits.length} match${hits.length > 1 ? 'es' : ''}: ${hits.map(([a, b]) => `${a + 1} to ${b}`).join(', ')}` : 'no match') : `${seq.length} residues`;
      draw(hits);
      ctx.event('motif', v);
    });
    el.querySelector('#motif-out').textContent = `${seq.length} residues`;
  },

  async builder(el, cfg, ctx) {
    const t = await D.tokens('ns3_atp');
    const start = cfg.start ?? '';
    el.innerHTML = `<div class="card panel-card"><p class="label">fold_input.json</p>
      <textarea id="json" class="json-edit" spellcheck="false" rows="18">${esc(start.replaceAll('{{SEQ}}', t.seq))}</textarea>
      <div class="bar"><button type="button" class="btn small" id="paste-seq">Insert the protein sequence at the cursor</button><button type="button" class="btn small ghost" id="reset">Start over</button></div>
      <div id="verdict" aria-live="polite"></div></div>`;
    const ta = el.querySelector('#json');
    const judge = () => {
      const r = checkInput(ta.value);
      ctx.state.input = r; ctx.state.target = t.seq;
      el.querySelector('#verdict').innerHTML = r.ok
        ? `<p class="ok-line">The input passes this site's checks: ${r.entities.reduce((n, e) => n + e.ids.length, 0)} chain(s), ${r.seeds} seed(s), so ${r.models} models.</p>`
        : `<div class="err"><b>Fix these before you run AF3:</b>${r.problems.map(p => `<p>${esc(p)}</p>`).join('')}</div>`;
      ctx.changed();
    };
    ta.addEventListener('input', judge);
    el.querySelector('#paste-seq').onclick = () => { const p = ta.selectionStart; ta.setRangeText(t.seq, p, ta.selectionEnd, 'end'); ta.focus(); judge(); };
    el.querySelector('#reset').onclick = () => { ta.value = start.replaceAll('{{SEQ}}', t.seq); judge(); };
    judge();
  },

  async msa(el, cfg, ctx) {
    const m = await D.msa();
    const n = m.coverage.length, W = 760, H = 200, L = 50, R = 10, T = 10, B = 34, max = m.depth - 1;
    const x = i => L + i / (n - 1) * (W - L - R), y = v => T + (1 - v / max) * (H - T - B);
    const svg = `<svg viewBox="0 0 ${W} ${H}" class="plot" role="img" aria-label="MSA coverage per residue">
      ${[0, 0.5, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${y(f * max)}" y2="${y(f * max)}" stroke="#ccc" stroke-width="0.6"/><text x="${L - 6}" y="${y(f * max) + 4}" text-anchor="end" class="ax">${Math.round(f * max)}</text>`).join('')}
      ${[100, 200, 300, 400, 500, 600].filter(t => t <= n).map(t => `<text x="${x(t - 1)}" y="${H - 14}" text-anchor="middle" class="ax">${t}</text>`).join('')}
      <polygon fill="#105456" opacity="0.85" points="${L},${y(0)} ${m.coverage.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} ${x(n - 1)},${y(0)}"/>
      <text x="12" y="${(H - B) / 2}" transform="rotate(-90 12 ${(H - B) / 2})" text-anchor="middle" class="ax">sequences</text>
      <text x="${(W + L) / 2}" y="${H - 1}" text-anchor="middle" class="ax">residue</text></svg>`;
    const hist = m.identity_hist, hmax = Math.max(...hist, 1);
    el.innerHTML = `<div class="card panel-card"><p class="label">The MSA: ${m.depth} sequences including the query</p>
      <p class="small">How many sequences in the MSA cover each residue (a letter, not a gap):</p>${svg}
      <p class="label">How similar the hits are to our sequence (fraction identical where aligned)</p>
      <div class="bars">${hist.map((c, i) => `<div class="hbar"><span class="mono">${(i / 10).toFixed(1)} to ${((i + 1) / 10).toFixed(1)}</span><i style="width:${(c / hmax * 100).toFixed(1)}%"></i><b class="mono">${c}</b></div>`).join('')}</div>
      <p class="label">The first rows of ns3.a3m</p><pre class="code msa-rows">${esc(m.first.slice(0, 16).map(r => `${r.h}\n${r.s}`).join('\n'))}</pre></div>`;
    ctx.event('msa', true);
  },

  async run(el, cfg, ctx) {
    const r = await D.run();
    const steps = Object.entries(r.timings);
    const max = Math.max(...steps.map(([, v]) => v.seconds), 1);
    const names = { msa: 'MSA from the ColabFold MMseqs2 server', ns3_atp_inference: 'Inference, protein + ATP, 25 models (one GPU)', ns3_apo_inference: 'Inference, protein alone, 25 models (one GPU)', ns3_atp_nomsa_inference: 'Inference, protein + ATP without the MSA, 25 models (one GPU)' };
    const logs = Object.keys(r.logs);
    el.innerHTML = `<div class="card panel-card"><p class="label">How long each step took on bgeissgpu-01</p>
      <div class="bars">${steps.map(([k, v]) => `<div class="hbar"><span>${esc(names[k] || k)}</span><i style="width:${(v.seconds / max * 100).toFixed(1)}%"></i><b class="mono">${(v.seconds / 60).toFixed(1)} min</b></div>`).join('')}</div>
      <p class="label">The GPU</p><pre class="code">${esc(r.gpu.join('\n'))}</pre>
      <p class="label">Logs</p><div class="bar"><select id="log-pick">${['runlog', ...logs].map(k => `<option value="${k}">${k === 'runlog' ? 'run.log (the script)' : esc(k)}</option>`).join('')}</select></div>
      <pre class="code log" id="log"></pre></div>`;
    const show = k => { el.querySelector('#log').textContent = k === 'runlog' ? r.runlog : r.logs[k]; ctx.event('log', k); };
    el.querySelector('#log-pick').onchange = e => show(e.target.value);
    show('runlog');
  },

  async files(el, cfg, ctx) {
    const job = cfg.job || 'ns3_atp';
    const s = await D.samples(job);
    const seeds = [...new Set(s.samples.map(r => r.seed))].sort((a, b) => a - b);
    const top = `${job}_`;
    const tree = [`${job}/`,
      ...seeds.flatMap(seed => [0, 1, 2, 3, 4].map(k => `├── seed-${seed}_sample-${k}/  (model.cif, confidences.json, summary_confidences.json)`)),
      '├── TERMS_OF_USE.md', `├── ${top}confidences.json`, `├── ${top}data.json`, `├── ${top}model.cif`, `├── ${top}ranking_scores.csv`, `└── ${top}summary_confidences.json`];
    el.innerHTML = `<div class="card panel-card"><p class="label">The output folder AF3 wrote</p><pre class="code tree">${esc(tree.join('\n'))}</pre>
      <p class="label">Open a file</p><div class="bar">${[`${job}_ranking_scores.csv`, `${job}_summary_confidences.json`, ...(job === 'ns3_atp' ? ['ns3_atp_input.json'] : [])].map(f => `<button type="button" class="btn small" data-f="${esc(f)}">${esc(f)}</button>`).join('')}</div>
      <pre class="code" id="file-view">Pick a file above.</pre></div>`;
    el.querySelectorAll('[data-f]').forEach(b => b.onclick = async () => { el.querySelector('#file-view').textContent = await D.textFile(b.dataset.f); ctx.event('open', b.dataset.f); });
  },

  async structure(el, cfg, ctx) { return viewerPanel(el, cfg, ctx, {}); },

  async plddt(el, cfg, ctx) {
    return viewerPanel(el, cfg, ctx, {
      below: '<div class="plot-box" id="plot"></div><div class="bands small" id="bands"></div>',
      async after(row, det, fv) {
        const v = det.res_plddt, cnt = [v.filter(x => x > 90).length, v.filter(x => x > 70 && x <= 90).length, v.filter(x => x > 50 && x <= 70).length, v.filter(x => x <= 50).length];
        el.querySelector('#bands').innerHTML = `<p class="label">Residues in each band, this model</p><div class="legend">${['Very high (> 90)', 'Confident (70 to 90)', 'Low (50 to 70)', 'Very low (50 or less)'].map((l, i) => `<span class="key"><i style="background:${['#0053D6', '#65CBF3', '#FFDB13', '#FF7D45'][i]}"></i>${l}: <b class="mono">${cnt[i]}</b></span>`).join('')}</div>`;
        plddtPlot(el.querySelector('#plot'), det.res_plddt, {
          onHover: n => fv.highlight(n, null),
          onClick: n => { fv.mark([n]); ctx.event('pick', n); }
        });
      }
    });
  },

  async pae(el, cfg, ctx) {
    return viewerPanel(el, cfg, ctx, {
      side: true,
      below: '<div class="pae-box" id="pae"></div>',
      async after(row, det, fv, job) {
        const t = await D.tokens(job);
        const labels = t.chain.map((c, i) => (c === 'A' ? `${t.seq[t.res[i] - 1]}${t.res[i]}` : `ATP ${t.atom[i] || ''}`.trim()));
        const nP = t.chain.filter(c => c === 'A').length;
        paeMap(el.querySelector('#pae'), det.pae, det.n, labels, {
          nProtein: nP,
          onHover: (i, j) => fv.highlight(i !== null && i < nP ? i + 1 : null, j !== null && j < nP ? j + 1 : null),
          onBox: b => { ctx.state.box = b; ctx.event('box', b); }
        });
      }
    });
  },

  async summary(el, cfg, ctx) {
    let job = cfg.job || 'ns3_atp';
    const draw = async () => {
      const row = await D.pick(job, cfg.sample);
      const raw = JSON.parse(await D.textFile(`${job}_summary_confidences.json`));
      const s = await D.samples(job);
      const chains = s.chain_ids;
      const cell = v => (v === null || v === undefined ? 'null' : typeof v === 'number' ? v.toFixed(2) : esc(String(v)));
      const rows = Object.keys(raw).map(k => {
        const v = raw[k];
        let shown;
        if (Array.isArray(v) && Array.isArray(v[0])) shown = `<table class="mat"><tr><th></th>${chains.map(c => `<th>${c}</th>`).join('')}</tr>${v.map((r, i) => `<tr><th>${chains[i] || i}</th>${r.map(x => `<td>${cell(x)}</td>`).join('')}</tr>`).join('')}</table>`;
        else if (Array.isArray(v)) shown = v.map((x, i) => `${chains[i] || i}: ${cell(x)}`).join(', ');
        else shown = v === null ? 'null' : typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(3)) : esc(v);
        return `<tr><td class="mono"><b>${esc(k)}</b></td><td class="mono">${shown}</td><td class="small">${esc(FIELD_HELP[k] || '')}</td></tr>`;
      }).join('');
      el.innerHTML = `<div class="card panel-card"><div class="bar">${jobSelect(job)}<span class="small muted">The top model, ${esc(D.sampleName(row))}. Chains: ${chains.map(c => (c === 'A' ? 'A = protein' : `${c} = ATP`)).join(', ')}.</span></div>
        <p class="label">${esc(job)}_summary_confidences.json, field by field</p>
        <table class="grid small fields">${rows}</table>
        <details><summary class="small">The file exactly as AF3 wrote it</summary><pre class="code">${esc(JSON.stringify(raw, null, 1))}</pre></details></div>`;
      el.querySelector('#job-pick').onchange = e => { job = e.target.value; ctx.event('job', job); draw(); };
    };
    await draw();
  },

  async ranking(el, cfg, ctx) {
    let job = cfg.job || 'ns3_atp';
    let key = 'ranking_score', dir = -1;
    const cols = [['seed', 'Seed', 0], ['sample', 'Sample', 0], ['ranking_score', 'ranking_score', 4], ['iptm', 'ipTM', 2], ['ptm', 'pTM', 2], ['fraction_disordered', 'frac. disordered', 2], ['has_clash', 'has_clash', 0], ['mean_plddt', 'mean pLDDT', 1], ['ca_rmsd_to_top', 'CA RMSD to top (A)', 2], ['hel_rmsd_to_top', 'helicase RMSD to top (A)', 2], ['atp_centroid_shift', 'ATP shift (A)', 1]];
    const draw = async () => {
      const s = await D.samples(job);
      const list = [...s.samples].sort((a, b) => dir * ((a[key] ?? -1e9) - (b[key] ?? -1e9)));
      const shown = cols.filter(c => list.some(r => r[c[0]] !== undefined && r[c[0]] !== null));
      el.innerHTML = `<div class="card panel-card"><div class="bar">${jobSelect(job)}<span class="small muted">${list.length} models. Click a heading to sort.</span></div>
        <div class="table-scroll"><table class="grid small rank"><thead><tr>${shown.map(([k, l]) => `<th><button type="button" class="linkish" data-k="${k}">${esc(l)}${k === key ? (dir < 0 ? ' ▼' : ' ▲') : ''}</button></th>`).join('')}</tr></thead>
        <tbody>${list.map(r => `<tr class="${r.seed === s.top[0] && r.sample === s.top[1] ? 'top-row' : ''}">${shown.map(([k, , d]) => `<td class="mono">${D.fmt(r[k], d)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        <div class="calc card"><p class="label">Rebuild a ranking score yourself</p>
          <div class="bar"><label class="small">ipTM <input id="c-iptm" class="q-input sm" value="${list[0].iptm === null || list[0].iptm === undefined ? 'null' : D.fmt(list[0].iptm)}"></label><label class="small">pTM <input id="c-ptm" class="q-input sm" value="${D.fmt(list[0].ptm)}"></label><label class="small">fraction_disordered <input id="c-fd" class="q-input sm" value="${D.fmt(list[0].fraction_disordered)}"></label><label class="small">has_clash <input id="c-cl" class="q-input sm" value="${D.fmt(list[0].has_clash, 0)}"></label></div>
          <p class="mono small" id="c-out"></p></div></div>`;
      const calc = () => {
        const g = id => Number(el.querySelector(id).value) || 0;
        const raw = el.querySelector('#c-iptm').value.trim().toLowerCase();
        // AF3 3.0.5 (confidences.py, get_ranking_score): ipTM is NaN for one chain, and then pTM
        // replaces the whole 0.8 x ipTM + 0.2 x pTM term
        const single = raw === '' || raw === 'null' || raw === 'nan';
        const v = (single ? g('#c-ptm') : 0.8 * g('#c-iptm') + 0.2 * g('#c-ptm')) + 0.5 * g('#c-fd') - 100 * g('#c-cl');
        el.querySelector('#c-out').textContent = single
          ? `ipTM is null (one chain), so AF3 uses pTM: ${g('#c-ptm')} + 0.5 x ${g('#c-fd')} - 100 x ${g('#c-cl')} = ${v.toFixed(3)}`
          : `0.8 x ${g('#c-iptm')} + 0.2 x ${g('#c-ptm')} + 0.5 x ${g('#c-fd')} - 100 x ${g('#c-cl')} = ${v.toFixed(3)}`;
      };
      el.querySelectorAll('.calc input').forEach(i => i.oninput = calc); calc();
      el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { if (key === b.dataset.k) dir = -dir; else { key = b.dataset.k; dir = -1; } ctx.event('sort', key); draw(); });
      el.querySelector('#job-pick').onchange = e => { job = e.target.value; ctx.event('job', job); draw(); };
    };
    await draw();
  },

  async ligand(el, cfg, ctx) {
    const job = cfg.job || 'ns3_atp';
    return viewerPanel(el, { ...cfg, job, mode: cfg.mode || 'plddt' }, ctx, {
      noJob: true,
      extraBar: '<label class="small"><input type="checkbox" id="ghosts"> Show ATP from all 25 models</label>',
      below: '<div id="lig-info"></div>',
      async after(row, det, fv) {
        fv.mark(row.atp_contacts || []);
        fv.focusLigand();
        const s = await D.samples(job);
        const t = await D.tokens(job);
        const probs = det.lig_contact_prob.map((p, i) => [i + 1, p]).filter(([, p]) => p >= 0.5).sort((a, b) => b[1] - a[1]);
        el.querySelector('#lig-info').innerHTML = `<div class="two"><div><p class="label">Residues with an atom within 4 Å of ATP in this model</p><p class="mono small">${(row.atp_contacts || []).map(n => `${t.seq[n - 1]}${n}`).join(' ') || 'none'}</p></div>
          <div><p class="label">contact_probs 0.5 or more (for each residue, the highest over the 31 ATP atoms)</p><p class="mono small">${probs.map(([n, p]) => `${t.seq[n - 1]}${n} ${p.toFixed(2)}`).join(', ') || 'none'}</p></div></div>
          <p class="small">ATP pLDDT in this model: mean ${row.lig_mean_plddt?.toFixed(1)}, per atom ${det.lig_plddt.map((v, i) => `<span style="border-bottom:3px solid ${plddtColor(v)}">${esc(t.atom[t.chain.indexOf('B') + i] || i + 1)} ${v.toFixed(0)}</span>`).join(' ')}</p>`;
        // atp_xyz is stored in the frame of the top model (helicase superposed). Move each pose
        // into the frame of the model on screen: x_here = (x_top - t) R, from x_top = x_here R^T + t.
        const toHere = p => (row.hel_R ? [0, 1, 2].map(c => (p[0] - row.hel_t[0]) * row.hel_R[0][c] + (p[1] - row.hel_t[1]) * row.hel_R[1][c] + (p[2] - row.hel_t[2]) * row.hel_R[2][c]) : p);
        const box = el.querySelector('#ghosts');
        const show = () => fv.addLigandGhosts(s.samples.filter(r => !(r.seed === row.seed && r.sample === row.sample) && r.atp_xyz).map(r => r.atp_xyz.map(toHere)));
        if (box.checked) show();
        box.onchange = e => {
          if (e.target.checked) { show(); ctx.event('ghosts', true); } else fv.clearGhosts();
        };
      }
    });
  }
};

// A 3D view with the model picker, color buttons and optional extras below it.
async function viewerPanel(el, cfg, ctx, opt) {
  let job = cfg.job || 'ns3_atp';
  let row = await D.pick(job, cfg.sample);
  el.innerHTML = `<div class="card panel-card"><div class="bar">${opt.noJob ? '' : jobSelect(job)}<span id="spick"></span>${modeBar(cfg.mode || 'plddt')}${opt.extraBar || ''}<button type="button" class="btn small ghost" id="reset-view">Reset view</button></div>
    <div class="${opt.side ? 'split' : ''}">${viewerBox('v3d', opt.side ? 440 : 420)}${opt.side ? opt.below : ''}</div>
    <div class="legend small" id="legend"></div><p class="small muted" id="picked">Left drag rotates, scroll zooms, right drag moves. Hover an atom to read its pLDDT. Click it to pick it.</p>${opt.side ? '' : opt.below || ''}</div>`;
  const fv = new FoldViewer(el.querySelector('#v3d'));
  fv.mode = cfg.mode || 'plddt';
  fv.onPick = a => { el.querySelector('#picked').textContent = a.hetflag ? `Picked ATP atom ${a.atom}, pLDDT ${a.b.toFixed(1)}` : `Picked ${a.resn} ${a.resi} (${D.domainOf(a.resi)}), atom ${a.atom}, pLDDT ${a.b.toFixed(1)}`; ctx.event('pick', a.hetflag ? 'ATP' : a.resi); };
  const setLegend = () => { el.querySelector('#legend').innerHTML = legend(fv.mode); };
  // a newer pick of run or model cancels an older load that is still waiting for its files
  let loadTok = 0;
  const load = async () => {
    const my = ++loadTok, r0 = row, j0 = job;
    const pick = await sampleSelect(j0, r0);
    if (my !== loadTok) return;
    el.querySelector('#spick').innerHTML = pick;
    el.querySelector('#sample-pick').onchange = async e => { const [a, b] = e.target.value.split(',').map(Number); row = await D.pick(job, [a, b]); ctx.event('sample', [a, b]); ctx.state.sample = row; await load(); };
    ctx.state.sample = r0; ctx.state.job = j0;
    const [cif, det] = await Promise.all([D.model(r0), D.detail(j0, r0)]);
    if (my !== loadTok) return;
    fv.load(cif);
    await opt.after?.(r0, det, fv, j0);
    setLegend();
  };
  el.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    el.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b));
    fv.setMode(b.dataset.mode); setLegend(); ctx.event('color', b.dataset.mode);
  });
  el.querySelector('#reset-view').onclick = () => fv.reset();
  const jp = el.querySelector('#job-pick');
  if (jp) jp.onchange = async e => { job = e.target.value; row = await D.pick(job, 'top'); ctx.event('job', job); await load(); };
  await load();
  return { destroy: () => fv.destroy() };
}

export async function mountPanel(el, cfg, ctx) {
  const b = builders[cfg?.type];
  if (!b) { el.innerHTML = `<p class="err">Unknown panel "${esc(cfg?.type)}".</p>`; return {}; }
  return (await b(el, cfg, ctx)) || {};
}

// Checks an exercise can ask for, beside its questions. Each is { "type": ..., "say": "..." }.
//   input      { "req": "ligand:ATP" }  the JSON in the builder meets this requirement (see af3input.js)
//   event      { "name": "color", "with": "domain" }  the student did this in the panel
export const CHECK_TYPES = ['input', 'event'];
export function checkState(ctx, checks) {
  return (checks || []).map(c => {
    let ok = false;
    if (c.type === 'input') ok = meets(ctx.state.input, c.req, ctx.state.target);
    if (c.type === 'event') ok = ctx.events.some(e => e.name === c.name && (c.with === undefined || JSON.stringify(e.value) === JSON.stringify(c.with)));
    return { ok, say: c.say };
  });
}
