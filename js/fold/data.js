// Loading the AlphaFold3 results that tools/make_data.py prepared. Everything is cached for as
// long as the page is open, so moving between exercises does not fetch anything twice.
const cache = new Map();
const get = (url, kind = 'json') => {
  if (!cache.has(url)) cache.set(url, fetch(url).then(r => {
    if (!r.ok) throw new Error(`Could not read ${url}.`);
    return kind === 'text' ? r.text() : r.json();
  }));
  return cache.get(url);
};

export const JOBS = {
  ns3_atp: { label: 'Protein + ATP', short: 'with ATP' },
  ns3_apo: { label: 'Protein alone', short: 'no ATP' },
  ns3_atp_nomsa: { label: 'Protein + ATP, no MSA', short: 'no MSA' }
};

// The flavivirus NS3 domains in NS3 numbering. The linker between them (171 to 179) belongs to neither.
export const DOMAINS = [
  { name: 'Protease', from: 1, to: 170 },
  { name: 'Helicase', from: 180, to: 619 }
];
export const domainOf = n => DOMAINS.find(d => n >= d.from && n <= d.to)?.name || 'Linker';

export const samples = job => get(`data/af3/${job}/samples.json`);
export const tokens = job => get(`data/af3/${job}/tokens.json`);
export const run = () => get('data/run.json');
export const msa = () => get('data/msa.json');
export const textFile = name => get(`data/files/${name}`, 'text');

// Picks a sample: "top" (the highest ranking score), or [seed, sample].
export async function pick(job, which = 'top') {
  const s = await samples(job);
  const [seed, k] = which === 'top' || !which ? s.top : which;
  const row = s.samples.find(r => r.seed === seed && r.sample === k);
  if (!row) throw new Error(`There is no seed ${seed} sample ${k} in ${job}.`);
  return row;
}

// Per-sample arrays: residue pLDDT, ligand atom pLDDT, the PAE matrix and ligand contact probabilities.
export async function detail(job, row) {
  const key = `detail/${job}/${row.seed}_${row.sample}`;
  if (!cache.has(key)) cache.set(key, get(`data/af3/${job}/s${row.seed}_${row.sample}.json`).then(d => {
    const bin = atob(d.pae8);
    const pae = new Float32Array(bin.length);
    for (let i = 0; i < bin.length; i++) pae[i] = bin.charCodeAt(i) / 8;
    return { ...d, pae };
  }));
  return cache.get(key);
}

export const model = row => textFile(row.cif);
export const sampleName = row => `seed ${row.seed}, sample ${row.sample}`;
export const fmt = (v, d = 2) => (v === null || v === undefined ? 'null' : typeof v === 'number' ? (Number.isInteger(v) && d === 0 ? String(v) : v.toFixed(d)) : String(v));
