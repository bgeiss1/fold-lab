# Fold Lab

AlphaFold3 structure prediction practice for MIP 662 (Week 5 recitation, Miniproject 1). Eleven
lessons, 23 exercises, all on real AlphaFold3 runs from bgeissgpu-01: a 619-residue flavivirus NS3
(protease + helicase) folded with one ATP, the same protein alone, and the protein + ATP without an
MSA. Students read the sequence motifs, write and fix an AF3 input JSON, look at the MSA, the run
timings and logs, the output folder, and then every confidence metric: pLDDT, PAE, pTM, ipTM,
chain_ptm, chain_iptm, chain_pair_iptm, chain_pair_pae_min, ranking_score, fraction_disordered,
has_clash, contact_probs and the spread over 25 models. Questions sit in answer boxes beside each
task. Ungraded: progress lives in each student's browser.

## Run it locally

```bash
cd ~/Desktop/Code/MIP662_practice_tool/fold-lab
node serve.mjs                 # http://localhost:8008/  and  http://localhost:8008/admin.html
# no Node on the Mac:
ELECTRON_RUN_AS_NODE=1 "/Applications/Visual Studio Code.app/Contents/MacOS/Code" serve.mjs
```

`bash tools/make_app.sh` builds **Fold Lab Dashboard.app** on the Desktop (port 8008).

## Edit lessons

`admin.html` (local only, never published) edits `data/lessons.json`. **Save** writes the file and
keeps a backup in `data/backups/`. **Publish** commits `data/lessons.json` and pushes.
Each exercise names a **panel** (what sits beside the task, see the table in the dashboard) and
optional **checks** (steps the student must do). Questions with a `fact` take their answer from the
AF3 data, so do not type those answers by hand.

## The AF3 data

`fold-lab-af3/af3_ns3_atp.sh` (kept beside this folder) made the runs on bgeissgpu-01: MSA from the
ColabFold MMseqs2 server (the AF3 module there is inference only), then AF3 3.0.5 with
`--run_data_pipeline=false`, five seeds per job. To redo the site's data from a new results tgz:

```bash
mkdir /tmp/af3 && tar xzf fold-lab-af3-results.tgz -C /tmp/af3
python3 tools/make_data.py /tmp/af3      # needs numpy and gemmi (pip install numpy gemmi)
node tools/fill_answers.mjs              # refreshes every data-driven answer
node tests/run.mjs
```

`make_data.py` only regroups and rounds AF3's numbers. It never changes them.

## Terms

AF3 output may be shared publicly for non-commercial teaching, with a conspicuous notice of the
AlphaFold 3 Output Terms of Use and a citation of Abramson et al. 2024. The footer of every page
carries both, and `data/files/` holds `AF3_OUTPUT_TERMS_OF_USE.md` and
`LEGALLY_BINDING_TERMS_OF_USE.txt`. Do not use Google or DeepMind branding on the site.

## Tests

```bash
node tests/run.mjs        # lessons, style rules, every answer against the data, the input checker, server, Pages build
node tests/walk.mjs       # (needs Playwright and the server running) completes every exercise in a browser
```

## Publish

`bash tools/setup_pages.sh` once (creates the public repo bgeiss1/fold-lab with a Pages workflow).
The Pages build leaves out the dashboard, the server, the tests, the scripts and `facts.json`.
