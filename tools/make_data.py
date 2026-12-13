#!/usr/bin/env python3
"""Turns the AlphaFold3 results from bgeissgpu-01 into the files the site reads.

    python3 tools/make_data.py <folder with input/ out/ logs/ timings.txt>   (the unpacked fold-lab-af3-results.tgz)

Needs numpy and gemmi (pip install numpy gemmi). Writes:
  data/files/            the mmCIF models, the input JSON and the ranking table, for students to download
  data/af3/<job>/        samples.json (every summary metric of every sample) and one <seed>_<sample>.json
                         per sample with per-residue pLDDT, PAE (packed) and ligand contact probabilities
  data/run.json          timings, GPU, the command lines and the run log
  data/facts.json        every number a lesson question asks for, so tests can check the answers
Never edits AF3's numbers: it only regroups and rounds them for the browser.
"""
import base64, csv, glob, json, os, re, shutil, sys
import numpy as np
import gemmi

SRC = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else 'af3_results')
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
DATA = os.path.join(ROOT, 'data')
JOBS = ['ns3_atp', 'ns3_apo', 'ns3_atp_nomsa']
PROTEASE = (1, 170)      # flavivirus NS3 protease domain, NS3 numbering
HELICASE = (180, 619)    # helicase domain, after the linker

def out(path, obj):
    path = os.path.join(DATA, path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f: json.dump(obj, f, separators=(',', ':'))

def r3(x): return None if x is None else round(float(x), 3)

def load_sample(job, d):
    tag = os.path.basename(d)
    seed, k = map(int, re.match(r'seed-(\d+)_sample-(\d+)', tag).groups())
    pre = os.path.join(d, f'{job}_{tag}')
    summ = json.load(open(pre + '_summary_confidences.json'))
    conf = json.load(open(pre + '_confidences.json'))
    st = gemmi.read_structure(pre + '_model.cif')
    return seed, k, summ, conf, st, pre + '_model.cif'

def tokens(conf, st):
    """Per-token labels. Protein residues are one token each, every ligand heavy atom is its own token."""
    tc, tr = conf['token_chain_ids'], conf['token_res_ids']
    labels = []
    atom_names = {}
    for ch in st[0]:
        for r in ch:
            if r.het_flag == 'H' or not gemmi.find_tabulated_residue(r.name) or not gemmi.find_tabulated_residue(r.name).is_amino_acid():
                atom_names[ch.name] = [a.name for a in r]
    seen = {}
    for c, r in zip(tc, tr):
        i = seen.get(c, 0); seen[c] = i + 1
        labels.append(atom_names[c][i] if c in atom_names else None)
    return tc, tr, labels

def protein_ca(st, chain='A'):
    return np.array([r['CA'][0].pos.tolist() for r in st[0][chain]])

def ligand_xyz(st, chain='B'):
    try: return np.array([a.pos.tolist() for a in st[0][chain][0]])
    except Exception: return None

def kabsch(P, Q):
    """Rotation and shift that put P on Q."""
    pc, qc = P.mean(0), Q.mean(0)
    H = (P - pc).T @ (Q - qc)
    U, S, Vt = np.linalg.svd(H)
    dd = np.sign(np.linalg.det(Vt.T @ U.T))
    R = Vt.T @ np.diag([1, 1, dd]) @ U.T
    return R, qc - pc @ R.T

def contacts(st, cutoff=4.0):
    """Protein residues with any heavy atom within cutoff of any ATP atom."""
    lig = ligand_xyz(st)
    if lig is None: return []
    hits = []
    for r in st[0]['A']:
        xyz = np.array([a.pos.tolist() for a in r])
        d = np.min(np.linalg.norm(xyz[:, None] - lig[None], axis=-1))
        if d <= cutoff: hits.append({'num': r.seqid.num, 'name': r.name, 'min': round(float(d), 2)})
    return hits

def main():
    facts = {}
    seq = None
    plain = os.path.join(SRC, 'input', 'ns3_atp_plain.json')
    if not os.path.exists(plain): plain = os.path.join(SRC, 'input', 'ns3_atp.json')
    inp = json.load(open(plain))
    seq = inp['sequences'][0]['protein']['sequence']
    files = os.path.join(DATA, 'files'); os.makedirs(files, exist_ok=True)
    shutil.copy(plain, os.path.join(files, 'ns3_atp_input.json'))
    facts['seq.length'] = len(seq)
    m = re.search(r'G.GKT', seq); facts['seq.walkerA_K'] = m.start() + 4 if m else None
    m = re.search(r'DEAH', seq); facts['seq.DEAH_D'] = m.start() + 1 if m else None
    facts['seq.count_C'] = seq.count('C')

    # The MSA (from the ColabFold MMseqs2 server on bgeissgpu-01): depth and coverage per residue
    a3m = os.path.join(SRC, 'msa', 'ns3.a3m')
    if os.path.exists(a3m):
        recs = [l.strip() for l in open(a3m) if l.strip() and not l.startswith('>')]
        cols = [''.join(c for c in r if not c.islower()) for r in recs]
        cov = [sum(1 for r in cols[1:] if r[i] != '-') for i in range(len(seq))]
        ident = []
        for r in cols[1:]:
            al = [(a, b) for a, b in zip(r, seq) if a != '-']
            ident.append(sum(a == b for a, b in al) / max(1, len(al)))
        out('msa.json', {'depth': len(recs), 'coverage': cov, 'identity_hist': np.histogram(ident, bins=10, range=(0, 1))[0].tolist(),
                         'first': [{'h': h, 's': s} for h, s in zip([l.strip() for l in open(a3m) if l.startswith('>')][:30], recs[:30])]})
        facts['msa.depth'] = len(recs)
        facts['msa.min_coverage'] = min(cov); facts['msa.min_coverage_res'] = cov.index(min(cov)) + 1
        facts['msa.median_coverage'] = int(np.median(cov))

    for job in JOBS:
        jd = os.path.join(SRC, 'out', job)
        if not os.path.isdir(jd): print('missing', jd); continue
        dirs = sorted(glob.glob(os.path.join(jd, 'seed-*_sample-*')), key=lambda p: tuple(map(int, re.findall(r'\d+', os.path.basename(p)))))
        ranking = list(csv.DictReader(open(glob.glob(os.path.join(jd, '*ranking_scores.csv'))[0])))
        shutil.copy(glob.glob(os.path.join(jd, '*ranking_scores.csv'))[0], os.path.join(files, f'{job}_ranking_scores.csv'))
        rows, top_st, samples = [], None, []
        for d in dirs:
            seed, k, summ, conf, st, cif = load_sample(job, d)
            samples.append((seed, k, summ, conf, st, cif))
        # AF3 rounds the summary JSONs to two decimals, so models tie there. ranking_scores.csv keeps
        # full precision and is what AF3 used to pick its top model, so rank by the CSV.
        full = {(int(r['seed']), int(r['sample'])): float(r['ranking_score']) for r in ranking}
        best = max(samples, key=lambda s: full[(s[0], s[1])])
        top_st = best[4]
        ref_ca = protein_ca(top_st); ref_lig = ligand_xyz(top_st)
        tc, tr, tl = tokens(best[3], top_st)
        out(f'af3/{job}/tokens.json', {'chain': tc, 'res': tr, 'atom': tl, 'seq': seq})
        for seed, k, summ, conf, st, cif in samples:
            name = f'{job}_seed-{seed}_sample-{k}_model.cif'
            shutil.copy(cif, os.path.join(files, name))
            ca = protein_ca(st)
            R, t = kabsch(ca, ref_ca)
            ca_rmsd = float(np.sqrt(((ca @ R.T + t - ref_ca) ** 2).sum(1).mean()))
            row = {'seed': seed, 'sample': k, 'cif': name}
            for key in ('ptm', 'iptm', 'fraction_disordered', 'has_clash', 'num_recycles'):
                row[key] = r3(summ.get(key))
            row['ranking_score'] = round(full[(seed, k)], 4)
            row['ranking_score_summary'] = r3(summ.get('ranking_score'))
            for key in ('chain_ptm', 'chain_iptm'):
                row[key] = [r3(x) for x in summ.get(key) or []]
            for key in ('chain_pair_iptm', 'chain_pair_pae_min'):
                row[key] = [[r3(x) for x in rr] for rr in summ.get(key) or []]
            row['ca_rmsd_to_top'] = round(ca_rmsd, 2)
            # the ATP sits on the helicase, and the protease can swing, so compare ATP poses after
            # superposing the helicase domain only
            Hs = slice(HELICASE[0] - 1, HELICASE[1])
            Rh, th = kabsch(ca[Hs], ref_ca[Hs])
            row['hel_rmsd_to_top'] = round(float(np.sqrt(((ca[Hs] @ Rh.T + th - ref_ca[Hs]) ** 2).sum(1).mean())), 2)
            # the helicase superposition itself (x_top = x @ R.T + t), so the viewer can move the
            # ATP poses, which are stored in the top model's frame, into this model's frame
            row['hel_R'] = [[round(float(v), 6) for v in rr] for rr in Rh]
            row['hel_t'] = [round(float(v), 4) for v in th]
            row['_full'] = full[(seed, k)]
            lig = ligand_xyz(st)
            if lig is not None and ref_lig is not None:
                lig2 = lig @ Rh.T + th
                row['atp_rmsd_to_top'] = round(float(np.sqrt(((lig2 - ref_lig) ** 2).sum(1).mean())), 2)
                row['atp_centroid_shift'] = round(float(np.linalg.norm(lig2.mean(0) - ref_lig.mean(0))), 2)
                row['atp_contacts'] = [c['num'] for c in contacts(st)]
                row['atp_xyz'] = [[round(v, 2) for v in p] for p in lig2.tolist()]
            # per residue (token) pLDDT: AF3 gives it per atom, so average the atoms of each residue
            pl = np.array(conf['atom_plddts']); ach = conf['atom_chain_ids']
            res_pl, lig_pl = [], []
            i = 0
            for ch in st[0]:
                for r in ch:
                    n = len(r)
                    vals = pl[i:i + n]; i += n
                    if ch.name == 'A': res_pl.append(round(float(vals.mean()), 2))
                    else: lig_pl.extend(round(float(v), 1) for v in vals)
            pae = np.array(conf['pae'], dtype=float)
            packed = base64.b64encode(np.clip(np.round(pae * 8), 0, 255).astype(np.uint8).tobytes()).decode()
            cp = np.array(conf['contact_probs'], dtype=float)
            nA = sum(1 for c in tc if c == 'A')
            lig_cp = cp[nA:, :nA].max(0).round(2).tolist() if len(tc) > nA else []
            out(f'af3/{job}/s{seed}_{k}.json', {'res_plddt': res_pl, 'lig_plddt': lig_pl, 'n': len(tc), 'pae8': packed, 'lig_contact_prob': lig_cp})
            row['mean_plddt'] = round(float(np.mean(res_pl)), 1)
            row['lig_mean_plddt'] = round(float(np.mean(lig_pl)), 1) if lig_pl else None
            rows.append(row)
        rows.sort(key=lambda r: -r['_full'])   # full precision, the order AF3 used
        for r in rows: r.pop('_full')
        top = rows[0]
        out(f'af3/{job}/samples.json', {'job': job, 'top': [top['seed'], top['sample']], 'chain_ids': ['A', 'B'] if job != 'ns3_apo' else ['A'], 'samples': rows})
        shutil.copy(glob.glob(os.path.join(jd, f'{job}_model.cif'))[0], os.path.join(files, f'{job}_model.cif'))
        shutil.copy(glob.glob(os.path.join(jd, f'{job}_summary_confidences.json'))[0], os.path.join(files, f'{job}_summary_confidences.json'))

        # facts for the questions
        F = lambda k, v: facts.__setitem__(f'{job}.{k}', v)
        F('n_tokens', len(tc)); F('n_samples', len(rows)); F('top_seed', top['seed']); F('top_sample', top['sample'])
        for key in ('ranking_score', 'ptm', 'iptm', 'fraction_disordered', 'has_clash', 'mean_plddt', 'lig_mean_plddt'):
            F(f'top.{key}', top[key])
        F('top.chain_ptm_A', top['chain_ptm'][0])
        if job in ('ns3_atp', 'ns3_atp_nomsa'):
            F('top.chain_ptm_B', top['chain_ptm'][1]); F('top.chain_iptm_B', top['chain_iptm'][1])
            F('top.chain_pair_iptm_AB', top['chain_pair_iptm'][0][1]); F('top.chain_pair_pae_min_AB', top['chain_pair_pae_min'][0][1])
            F('top.chain_pair_pae_min_BA', top['chain_pair_pae_min'][1][0])
            F('top.ranking_score_full', top['ranking_score'])
            F('top.atp_contacts', top['atp_contacts'])
            F('n_atp_within_2A', sum(1 for r in rows if r['atp_centroid_shift'] <= 2.0))
            F('max_atp_centroid_shift', max(r['atp_centroid_shift'] for r in rows))
            F('worst_iptm', min(r['iptm'] for r in rows))
        # AF3 3.0.5 get_ranking_score: with one chain ipTM is NaN and pTM replaces 0.8 ipTM + 0.2 pTM
        core = top['ptm'] if top['iptm'] is None else 0.8 * top['iptm'] + 0.2 * top['ptm']
        F('top.formula', round(core + 0.5 * top['fraction_disordered'] - 100 * (top['has_clash'] or 0), 3))
        F('top.ranking_score_full', top['ranking_score'])
        F('n_has_clash', sum(1 for r in rows if r['has_clash']))
        F('ranking_spread', round(rows[0]['ranking_score'] - rows[-1]['ranking_score'], 3))
        F('max_ca_rmsd_to_top', max(r['ca_rmsd_to_top'] for r in rows))
        F('max_hel_rmsd_to_top', max(r['hel_rmsd_to_top'] for r in rows))
        F('n_ca_rmsd_above_5', sum(1 for r in rows if r['ca_rmsd_to_top'] > 5))
        # domain PAE and pLDDT for the top sample
        s = json.load(open(os.path.join(DATA, f'af3/{job}/s{top["seed"]}_{top["sample"]}.json')))
        n = s['n']; pae = np.frombuffer(base64.b64decode(s['pae8']), dtype=np.uint8).reshape(n, n) / 8
        P = slice(PROTEASE[0] - 1, PROTEASE[1]); H = slice(HELICASE[0] - 1, HELICASE[1])
        F('pae.protease', round(float(pae[P, P].mean()), 1)); F('pae.helicase', round(float(pae[H, H].mean()), 1))
        F('pae.prot_to_hel', round(float(pae[P, H].mean()), 1)); F('pae.hel_to_prot', round(float(pae[H, P].mean()), 1))
        pl = np.array(s['res_plddt'])
        F('plddt.frac_above_90', round(float((pl > 90).mean() * 100), 1))
        F('plddt.n_very_high', int((pl > 90).sum()))   # the bands the site draws: > 90, 70 to 90, 50 to 70, 50 or less
        F('plddt.n_very_low', int((pl <= 50).sum()))
        F('plddt.n_below_70', int((pl <= 70).sum()))
        F('plddt.min_res', int(pl.argmin()) + 1); F('plddt.min', float(pl.min()))
        F('plddt.protease_mean', round(float(pl[P].mean()), 1)); F('plddt.helicase_mean', round(float(pl[H].mean()), 1))
        if s['lig_contact_prob']:
            lc = np.array(s['lig_contact_prob'])
            F('contact.n_above_0.5', int((lc >= 0.5).sum()))   # the panel lists 0.5 or more
            F('contact.best_res', int(lc.argmax()) + 1)

    # the run itself
    run = {}
    tp = os.path.join(SRC, 'timings.txt')
    if os.path.exists(tp):
        for line in open(tp):
            p = line.split()
            if len(p) >= 2: run[p[0]] = {'seconds': int(p[1]), 'kernel': p[2] if len(p) > 2 else None}
    for k, v in run.items(): facts[f'run.{k}_min'] = round(v['seconds'] / 60, 1)
    g = os.path.join(SRC, 'logs', 'gpu.txt')
    gpu = open(g).read().strip().splitlines() if os.path.exists(g) else []
    logs = {}
    for p in sorted(glob.glob(os.path.join(SRC, 'logs', '*'))):
        if os.path.basename(p) == 'gpu.txt': continue
        # long logs: keep the start (token count, bucket size) and the end (timings), drop the middle
        txt = open(p, errors='replace').read()
        if len(txt) > 60000:
            head = txt[:20000].rsplit('\n', 1)[0]; tail = txt[-40000:].split('\n', 1)[-1]
            txt = f'{head}\n\n[... {len(txt) - len(head) - len(tail)} characters of the middle of this log left out ...]\n\n{tail}'
        logs[os.path.basename(p)] = txt
    out('run.json', {'timings': run, 'gpu': gpu, 'logs': logs, 'runlog': open(os.path.join(SRC, 'run.log'), errors='replace').read()[-20000:] if os.path.exists(os.path.join(SRC, 'run.log')) else ''})
    terms = glob.glob(os.path.join(SRC, 'out', 'ns3_atp', 'TERMS_OF_USE.md'))
    if terms: shutil.copy(terms[0], os.path.join(files, 'AF3_OUTPUT_TERMS_OF_USE.md'))
    # the notice the AF3 Output Terms ask for when output is published (section 5 of the terms)
    open(os.path.join(files, 'LEGALLY_BINDING_TERMS_OF_USE.txt'), 'w').write(
        'By using this information, you agree to AlphaFold 3 Output Terms of Use found at '
        'https://github.com/google-deepmind/alphafold3/blob/main/OUTPUT_TERMS_OF_USE.md.\n\n'
        'To request access to the AlphaFold 3 model parameters, follow the process set out at '
        'https://github.com/google-deepmind/alphafold3. You may only use these if received directly from Google. '
        'Use is subject to terms of use available at '
        'https://github.com/google-deepmind/alphafold3/blob/main/WEIGHTS_TERMS_OF_USE.md.\n')
    out('facts.json', facts)
    print(json.dumps(facts, indent=1))

if __name__ == '__main__':
    main()
