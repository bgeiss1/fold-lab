// The 3D view: a 3Dmol.js viewer that shows one AF3 model, colored by pLDDT (the per-atom
// confidence AF3 writes in the B-factor column of its mmCIF), by chain, by domain or rainbow.
import { DOMAINS } from './data.js';

// The four pLDDT bands and colors that the AlphaFold Protein Structure Database uses, so the
// pictures here match what students will see elsewhere.
export const PLDDT_BANDS = [
  { min: 90, color: '#0053D6', label: 'Very high (pLDDT > 90)' },
  { min: 70, color: '#65CBF3', label: 'Confident (70 to 90)' },
  { min: 50, color: '#FFDB13', label: 'Low (50 to 70)' },
  { min: -1, color: '#FF7D45', label: 'Very low (50 or less)' }
];
export const plddtColor = v => PLDDT_BANDS.find(b => v > b.min || b.min < 0).color;
const DOMAIN_COLORS = { Protease: '#105456', Linker: '#CCCCCC', Helicase: '#C8C372' };
const domainColor = n => { const d = DOMAINS.find(x => n >= x.from && n <= x.to); return DOMAIN_COLORS[d ? d.name : 'Linker']; };

export class FoldViewer {
  constructor(el) {
    this.el = el;
    this.v = $3Dmol.createViewer(el, { backgroundColor: 'white', antialias: true });
    this.mode = 'plddt';
    this.extra = [];
    this.marked = [];
    this.onPick = null;
    this.opacity = 1;
  }
  load(cifText) {
    this.v.removeAllModels();
    this.v.removeAllShapes();
    this.v.removeAllLabels();
    this.m = this.v.addModel(cifText, 'cif');
    this.extra = [];
    this.draw();
    this.v.zoomTo();
    this.v.render();
  }
  // A second copy of ATP from another sample, drawn thin, for the ligand lesson.
  addLigandGhosts(list) {
    for (const xyz of list) {
      for (let i = 0; i < xyz.length; i++) this.v.addSphere({ center: { x: xyz[i][0], y: xyz[i][1], z: xyz[i][2] }, radius: 0.25, color: '#7E5475', opacity: 0.55 });
    }
    this.v.render();
  }
  clearGhosts() { this.v.removeAllShapes(); this.v.render(); }
  colorFn() {
    if (this.mode === 'plddt') return a => plddtColor(a.b);
    if (this.mode === 'domain') return a => (a.chain === 'A' ? domainColor(a.resi) : '#7E5475');
    return null;
  }
  draw() {
    if (!this.m) return;
    const v = this.v;
    v.setStyle({}, {});
    const fn = this.colorFn();
    const cartoon = fn ? { colorfunc: fn } : this.mode === 'chain' ? { color: '#1E4D2B' } : { color: 'spectrum' };
    v.setStyle({ chain: 'A' }, { cartoon: { ...cartoon, opacity: this.opacity } });
    const lig = fn ? { colorfunc: fn, radius: 0.32 } : { colorscheme: 'greenCarbon', radius: 0.32 };
    v.setStyle({ hetflag: true }, { stick: lig });
    for (const n of this.marked) v.addStyle({ chain: 'A', resi: n }, { stick: { radius: 0.18, ...(fn ? { colorfunc: fn } : { colorscheme: 'default' }) } });
    v.setClickable({}, true, a => this.onPick?.(a));
    v.setHoverable({}, true, a => {
      if (this._hl) v.removeLabel(this._hl);
      const name = a.hetflag ? `${a.resn} ${a.atom}` : `${a.resn} ${a.resi}`;
      this._hl = v.addLabel(`${name}  pLDDT ${a.b.toFixed(1)}`, { position: a, backgroundColor: '#1E4D2B', fontColor: 'white', fontSize: 12, backgroundOpacity: 0.9 });
      v.render();
    }, () => { if (this._hl) { v.removeLabel(this._hl); this._hl = null; v.render(); } });
    v.render();
  }
  setMode(m) { this.mode = m; this.draw(); }
  // Residues to show as sticks (contacts, a picked pair from the PAE map).
  mark(list) { this.marked = list; this.draw(); }
  highlight(resA, resB) {
    this.v.removeAllShapes();
    for (const r of [resA, resB]) if (r) {
      const at = this.m.selectedAtoms({ chain: 'A', resi: r, atom: 'CA' })[0];
      if (at) this.v.addSphere({ center: at, radius: 1.6, color: '#D9782D', opacity: 0.85 });
    }
    if (resA && resB) {
      const a = this.m.selectedAtoms({ chain: 'A', resi: resA, atom: 'CA' })[0], b = this.m.selectedAtoms({ chain: 'A', resi: resB, atom: 'CA' })[0];
      if (a && b) this.v.addCylinder({ start: a, end: b, radius: 0.25, color: '#D9782D', dashed: true });
    }
    this.v.render();
  }
  focusLigand() { this.opacity = 0.6; this.draw(); this.v.zoomTo({ hetflag: true }); this.v.zoom(0.3); this.v.render(); }
  reset() { this.v.zoomTo(); this.v.render(); }
  destroy() { try { this.v.clear(); } catch { /* already gone */ } this.el.innerHTML = ''; }
}

export function legend(mode) {
  if (mode === 'plddt') return PLDDT_BANDS.map(b => `<span class="key"><i style="background:${b.color}"></i>${b.label}</span>`).join('');
  if (mode === 'domain') return Object.entries(DOMAIN_COLORS).map(([k, c]) => `<span class="key"><i style="background:${c}"></i>${k}</span>`).join('') + '<span class="key"><i style="background:#7E5475"></i>ATP</span>';
  if (mode === 'rainbow') return '<span class="key">Blue at the N terminus to red at the C terminus</span>';
  return '<span class="key"><i style="background:#1E4D2B"></i>Protein (chain A)</span><span class="key"><i style="background:#82C503"></i>ATP (chain B)</span>';
}
