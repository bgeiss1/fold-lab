// Small plots drawn without a library: the per-residue pLDDT trace (SVG) and the PAE map (canvas).
import { PLDDT_BANDS } from './viewer.js';
import { DOMAINS } from './data.js';

const NS = 'http://www.w3.org/2000/svg';

// pLDDT along the chain, with the four confidence bands behind it and the domains marked below.
export function plddtPlot(el, values, { onHover, onClick, marks = [] } = {}) {
  const W = 760, H = 230, L = 44, R = 10, T = 12, B = 46;
  const n = values.length, x = i => L + (i / Math.max(1, n - 1)) * (W - L - R), y = v => T + (1 - v / 100) * (H - T - B);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="plot" role="img" aria-label="pLDDT for each residue">`;
  const bands = [[90, 100], [70, 90], [50, 70], [0, 50]];
  bands.forEach(([a, b], i) => { s += `<rect x="${L}" y="${y(b)}" width="${W - L - R}" height="${y(a) - y(b)}" fill="${PLDDT_BANDS[i].color}" opacity="0.16"/>`; });
  for (const v of [0, 50, 70, 90, 100]) s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#ccc" stroke-width="0.6"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="ax">${v}</text>`;
  for (const d of DOMAINS) {
    const a = x(d.from - 1), b = x(Math.min(n, d.to) - 1);
    s += `<rect x="${a}" y="${H - B + 22}" width="${b - a}" height="8" fill="${d.name === 'Protease' ? '#105456' : '#C8C372'}"/><text x="${(a + b) / 2}" y="${H - 4}" text-anchor="middle" class="ax">${d.name}</text>`;
  }
  for (let t = 0; t <= n; t += 100) if (t) s += `<text x="${x(t - 1)}" y="${H - B + 14}" text-anchor="middle" class="ax">${t}</text>`;
  s += `<polyline fill="none" stroke="#000" stroke-width="1.1" points="${values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>`;
  for (const m of marks) s += `<line x1="${x(m - 1)}" x2="${x(m - 1)}" y1="${T}" y2="${H - B}" stroke="#7E5475" stroke-width="1.2" stroke-dasharray="3 2"/>`;
  s += `<text x="12" y="${(H - B) / 2}" transform="rotate(-90 12 ${(H - B) / 2})" text-anchor="middle" class="ax">pLDDT</text>`;
  s += `<line class="cursor" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="#D9782D" stroke-width="1.5" visibility="hidden"/>`;
  s += '</svg><p class="readout small mono" aria-live="polite">Move the mouse over the plot to read a residue.</p>';
  el.innerHTML = s;
  const svg = el.querySelector('svg'), cur = svg.querySelector('.cursor'), out = el.querySelector('.readout');
  const at = ev => {
    const r = svg.getBoundingClientRect();
    const px = (ev.clientX - r.left) / r.width * W;
    return Math.max(0, Math.min(n - 1, Math.round((px - L) / (W - L - R) * (n - 1))));
  };
  svg.addEventListener('mousemove', ev => {
    const i = at(ev);
    cur.setAttribute('x1', x(i)); cur.setAttribute('x2', x(i)); cur.setAttribute('visibility', 'visible');
    out.textContent = `Residue ${i + 1}: pLDDT ${values[i].toFixed(1)}`;
    onHover?.(i + 1);
  });
  svg.addEventListener('click', ev => onClick?.(at(ev) + 1));
  svg.addEventListener('mouseleave', () => { cur.setAttribute('visibility', 'hidden'); onHover?.(null); });
}

// The PAE map. Row i is the token the structure is aligned on, column j the token whose error is
// read, exactly as AF3 stores it (pae[i][j]). Low error is dark green, 30 A and above is white.
const lerp = (a, b, t) => Math.round(a + (b - a) * t);
export function paeColor(v) {
  const t = Math.min(1, v / 30);
  return [lerp(0x1E, 0xff, t), lerp(0x4D, 0xff, t), lerp(0x2B, 0xff, t)];
}

// The map is cut into blocks along the dashed lines: protease, linker, helicase and (with a ligand)
// the ATP atoms, on both axes. Students click a block instead of drawing a box. The arrow keys
// move between blocks and Enter picks one, for keyboard users.
export function paeBlocks(n, nProtein = n) {
  const seg = [];
  let at = 1;
  for (const d of DOMAINS) {
    const to = Math.min(nProtein, d.to);
    if (d.from > at) seg.push({ name: 'Linker', from: at, to: d.from - 1 });
    if (to >= d.from) seg.push({ name: d.name, from: d.from, to });
    at = to + 1;
  }
  if (at <= nProtein) seg.push({ name: 'Linker', from: at, to: nProtein });
  if (nProtein < n) seg.push({ name: 'ATP', from: nProtein + 1, to: n });
  return seg;
}

export function paeMap(el, pae, n, labels, { onHover, onBox, nProtein = n } = {}) {
  const seg = paeBlocks(n, nProtein);
  el.innerHTML = `<div class="pae-wrap"><canvas class="pae" width="${n}" height="${n}" aria-hidden="true"></canvas><canvas class="pae-over" width="600" height="600" tabindex="0" role="application" aria-label="Predicted aligned error map. Arrow keys move between blocks, Enter picks one."></canvas></div>
    <div class="pae-scale"><span>0 A</span><i></i><span>30 A</span></div>
    <p class="readout small mono">Move the mouse over the map to read one value.</p>
    <p class="boxout small mono" aria-live="polite">Click a block of the map (the dashed lines are its edges) to read its mean PAE.</p>
    <p class="small muted">Blocks: ${seg.map(b => `${b.name} ${b.from} to ${b.to}`).join(', ')}${nProtein < n ? ' (the ATP rows and columns are its atoms)' : ''}.</p>`;
  const c = el.querySelector('canvas.pae'), ctx = c.getContext('2d');
  const img = ctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) { const [r, g, b] = paeColor(pae[i]); img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  const over = el.querySelector('canvas.pae-over'), o = over.getContext('2d'), S = 600 / n;
  const rect = (r, k, style, w) => { o.strokeStyle = style; o.lineWidth = w; o.strokeRect((seg[k].from - 1) * S, (seg[r].from - 1) * S, (seg[k].to - seg[k].from + 1) * S, (seg[r].to - seg[r].from + 1) * S); };
  let box = null, picked = null, hover = null;
  const draw = () => {
    o.clearRect(0, 0, 600, 600);
    o.strokeStyle = '#000'; o.lineWidth = 1; o.setLineDash([4, 3]);
    for (const b of seg.slice(1)) {
      const e = b.from - 1;
      if (b.name === 'ATP') { o.setLineDash([]); o.strokeStyle = '#7E5475'; o.lineWidth = 2; }
      o.beginPath(); o.moveTo(e * S, 0); o.lineTo(e * S, 600); o.moveTo(0, e * S); o.lineTo(600, e * S); o.stroke();
    }
    o.setLineDash([]);
    if (hover && !(picked && hover[0] === picked[0] && hover[1] === picked[1])) { o.fillStyle = 'rgba(217,120,45,0.18)'; o.fillRect((seg[hover[1]].from - 1) * S, (seg[hover[0]].from - 1) * S, (seg[hover[1]].to - seg[hover[1]].from + 1) * S, (seg[hover[0]].to - seg[hover[0]].from + 1) * S); rect(hover[0], hover[1], '#D9782D', 1.5); }
    if (picked) rect(picked[0], picked[1], '#D9782D', 3);
  };
  const segOf = t => seg.findIndex(b => t + 1 >= b.from && t + 1 <= b.to);
  const pick = (r, k) => {
    picked = [r, k];
    const R = seg[r], K = seg[k];
    let sum = 0;
    for (let i = R.from - 1; i < R.to; i++) for (let j = K.from - 1; j < K.to; j++) sum += pae[i * n + j];
    const mean = sum / ((R.to - R.from + 1) * (K.to - K.from + 1));
    box = { rows: [R.from, R.to], cols: [K.from, K.to], rowBlock: R.name, colBlock: K.name, mean };
    el.querySelector('.boxout').textContent = `Block: aligned on ${R.name} (${labels[R.from - 1]} to ${labels[R.to - 1]}), error in ${K.name} (${labels[K.from - 1]} to ${labels[K.to - 1]}). Mean PAE ${mean.toFixed(1)} A.`;
    draw();
    onBox?.(box);
  };
  draw();
  const out = el.querySelector('.readout');
  const cell = ev => {
    const r = over.getBoundingClientRect();
    return [Math.min(n - 1, Math.max(0, Math.floor((ev.clientY - r.top) / r.height * n))), Math.min(n - 1, Math.max(0, Math.floor((ev.clientX - r.left) / r.width * n)))];
  };
  over.addEventListener('pointermove', ev => {
    const [i, j] = cell(ev);
    out.textContent = `Aligned on ${labels[i]}, error in ${labels[j]}: ${pae[i * n + j].toFixed(1)} A (block ${seg[segOf(i)].name} x ${seg[segOf(j)].name})`;
    const h = [segOf(i), segOf(j)];
    if (!hover || h[0] !== hover[0] || h[1] !== hover[1]) { hover = h; draw(); }
    onHover?.(i, j);
  });
  over.addEventListener('pointerleave', () => { hover = null; draw(); onHover?.(null, null); });
  over.addEventListener('click', ev => { const [i, j] = cell(ev); pick(segOf(i), segOf(j)); });
  over.addEventListener('keydown', ev => {
    const cur = hover || picked || [0, 0], m = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[ev.key];
    if (m) { ev.preventDefault(); hover = [Math.max(0, Math.min(seg.length - 1, cur[0] + m[0])), Math.max(0, Math.min(seg.length - 1, cur[1] + m[1]))]; draw(); out.textContent = `Block ${seg[hover[0]].name} x ${seg[hover[1]].name}. Press Enter to pick it.`; }
    else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(...cur); }
  });
  return {
    box: () => box,
    blocks: seg,
    // pick the block holding these token numbers (1 based), for the page tests
    select(i, j) { pick(segOf(i - 1), segOf(j - 1)); }
  };
}
