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

export function paeMap(el, pae, n, labels, { onHover, onBox, nProtein = n } = {}) {
  el.innerHTML = `<div class="pae-wrap"><canvas class="pae" width="${n}" height="${n}" aria-label="Predicted aligned error map"></canvas><canvas class="pae-over" width="600" height="600"></canvas></div>
    <div class="pae-scale"><span>0 A</span><i></i><span>30 A</span></div>
    <p class="readout small mono">Move the mouse over the map to read one value.</p>
    <p class="boxout small mono" aria-live="polite">Drag on the map (or click two corners) to draw a box and read its mean PAE. Edges snap to the dashed lines; hold Alt to turn that off. You can also type the box below.</p>
    <form class="pae-form bar small"><label>Rows (aligned on) <input class="q-input sm" name="i0" inputmode="numeric" aria-label="First row"> to <input class="q-input sm" name="i1" inputmode="numeric" aria-label="Last row"></label>
      <label>Columns (error in) <input class="q-input sm" name="j0" inputmode="numeric" aria-label="First column"> to <input class="q-input sm" name="j1" inputmode="numeric" aria-label="Last column"></label>
      <button type="submit" class="btn small">Draw box</button><button type="button" class="btn small ghost" data-clear>Clear box</button></form>
    <p class="small muted">Rows and columns are token numbers: 1 to ${nProtein} are residues${nProtein < n ? `, ${nProtein + 1} to ${n} are the ATP atoms` : ''}.</p>`;
  const c = el.querySelector('canvas.pae'), ctx = c.getContext('2d');
  const img = ctx.createImageData(n, n);
  for (let i = 0; i < n * n; i++) { const [r, g, b] = paeColor(pae[i]); img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  const over = el.querySelector('canvas.pae-over'), o = over.getContext('2d'), S = 600 / n;
  const guides = () => {
    o.clearRect(0, 0, 600, 600);
    o.strokeStyle = '#000'; o.lineWidth = 1; o.setLineDash([4, 3]);
    for (const d of DOMAINS) for (const e of [d.from - 1, Math.min(nProtein, d.to)]) {
      o.beginPath(); o.moveTo(e * S, 0); o.lineTo(e * S, 600); o.stroke();
      o.beginPath(); o.moveTo(0, e * S); o.lineTo(600, e * S); o.stroke();
    }
    if (nProtein < n) { o.setLineDash([]); o.strokeStyle = '#7E5475'; o.lineWidth = 2; o.beginPath(); o.moveTo(nProtein * S, 0); o.lineTo(nProtein * S, 600); o.moveTo(0, nProtein * S); o.lineTo(600, nProtein * S); o.stroke(); }
    o.setLineDash([]);
  };
  guides();
  const out = el.querySelector('.readout'), boxOut = el.querySelector('.boxout'), form = el.querySelector('.pae-form');
  const cell = ev => {
    const r = over.getBoundingClientRect();
    return [Math.min(n - 1, Math.max(0, Math.floor((ev.clientY - r.top) / r.height * n))), Math.min(n - 1, Math.max(0, Math.floor((ev.clientX - r.left) / r.width * n)))];
  };
  let start = null, box = null;
  const drawBox = (a, b) => {
    guides();
    const [i0, i1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [j0, j1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    o.strokeStyle = '#D9782D'; o.lineWidth = 2.5; o.strokeRect(j0 * S, i0 * S, (j1 - j0 + 1) * S, (i1 - i0 + 1) * S);
    let sum = 0;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) sum += pae[i * n + j];
    const mean = sum / ((i1 - i0 + 1) * (j1 - j0 + 1));
    box = { rows: [i0 + 1, i1 + 1], cols: [j0 + 1, j1 + 1], mean };
    boxOut.textContent = `Box: aligned on ${labels[i0]} to ${labels[i1]}, error of ${labels[j0]} to ${labels[j1]}. Mean PAE ${mean.toFixed(1)} A.`;
    form.i0.value = i0 + 1; form.i1.value = i1 + 1; form.j0.value = j0 + 1; form.j1.value = j1 + 1;
    onBox?.(box);
  };
  form.addEventListener('submit', ev => {
    ev.preventDefault();
    const v = ['i0', 'i1', 'j0', 'j1'].map(k => Math.round(Number(form[k].value)));
    if (v.some(x => !Number.isFinite(x) || x < 1 || x > n)) { boxOut.textContent = `Give four token numbers from 1 to ${n}.`; return; }
    drawBox([v[0] - 1, v[2] - 1], [v[1] - 1, v[3] - 1]);
  });
  form.querySelector('[data-clear]').addEventListener('click', () => {
    box = null; guides(); form.reset();
    boxOut.textContent = 'Drag on the map (or click two corners) to draw a box and read its mean PAE. Edges snap to the dashed lines; hold Alt to turn that off. You can also type the box below.';
  });
  // Box drawing. Pointer events cover mouse, trackpad, touch and pen. Edges snap to the dashed
  // domain lines (and the ATP line) when the pointer is within 14 screen pixels of one; hold Alt
  // (Option) to turn snapping off. Drag from corner to corner, or click one corner and then the other.
  const edges = [0, n, ...(nProtein < n ? [nProtein] : []), ...DOMAINS.flatMap(d => [d.from - 1, Math.min(nProtein, d.to)])];
  const edgeAt = (ev, axis) => {
    const r = over.getBoundingClientRect();
    const px = axis === 'y' ? ev.clientY - r.top : ev.clientX - r.left, size = axis === 'y' ? r.height : r.width;
    const p = Math.min(n, Math.max(0, px / size * n));
    if (!ev.altKey) {
      const tol = 14 / size * n;
      const near = edges.reduce((a, e) => (Math.abs(e - p) < Math.abs(a - p) ? e : a), Infinity);
      if (Math.abs(near - p) <= tol) return near;
    }
    return Math.round(p);
  };
  const corner = ev => [edgeAt(ev, 'y'), edgeAt(ev, 'x')];
  const boxFrom = (a, b) => {
    let [i0, i1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [j0, j1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    if (i1 === i0) i1 = Math.min(n, i0 + 1), i0 = i1 - 1;
    if (j1 === j0) j1 = Math.min(n, j0 + 1), j0 = j1 - 1;
    drawBox([i0, j0], [i1 - 1, j1 - 1]);
  };
  const mark = c => { o.fillStyle = '#D9782D'; o.beginPath(); o.arc(c[1] * S, c[0] * S, 5, 0, 2 * Math.PI); o.fill(); };
  let anchor = null, downAt = null, moved = false;
  over.addEventListener('pointerdown', ev => {
    ev.preventDefault();
    over.setPointerCapture(ev.pointerId);
    downAt = [ev.clientX, ev.clientY]; moved = false;
    if (!anchor) start = corner(ev);
  });
  over.addEventListener('pointerup', ev => {
    if (!downAt) return;
    downAt = null;
    if (moved) { boxFrom(start || anchor, corner(ev)); start = null; anchor = null; return; }
    if (!anchor) { anchor = start; start = null; guides(); mark(anchor); boxOut.textContent = 'First corner set. Click the opposite corner (Esc to cancel).'; return; }
    boxFrom(anchor, corner(ev)); anchor = null; start = null;
  });
  over.addEventListener('pointercancel', () => { downAt = null; start = null; });
  window.addEventListener('keydown', ev => { if (ev.key === 'Escape' && anchor && el.isConnected) { anchor = null; box ? drawBox([box.rows[0] - 1, box.cols[0] - 1], [box.rows[1] - 1, box.cols[1] - 1]) : guides(); } });
  over.addEventListener('pointermove', ev => {
    if (downAt && Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 4) moved = true;
    if (downAt && moved && start) { boxFrom(start, corner(ev)); return; }
    if (anchor) { boxFrom(anchor, corner(ev)); mark(anchor); return; }
    const [i, j] = cell(ev);
    out.textContent = `Aligned on ${labels[i]}, error in ${labels[j]}: ${pae[i * n + j].toFixed(1)} A`;
    onHover?.(i, j);
  });
  over.addEventListener('mouseleave', () => onHover?.(null, null));
  return { box: () => box, select(i0, i1, j0, j1) { drawBox([i0 - 1, j0 - 1], [i1 - 1, j1 - 1]); } };
}
