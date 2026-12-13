#!/usr/bin/env bash
# Installs Fold Lab on the Mac from the tgz saved out of the project thread.
#   bash INSTALL.sh ~/Downloads/fold-lab.tgz
set -euo pipefail
TGZ="${1:?give the path to the fold-lab tgz}"
DEST=~/Desktop/Code/MIP662_practice_tool
mkdir -p "$DEST"
if [ -d "$DEST/fold-lab" ]; then mv "$DEST/fold-lab" "$DEST/fold-lab_backup_$(date +%Y%m%d%H%M%S)"; fi
tar -xzf "$TGZ" -C "$DEST"
cd "$DEST/fold-lab"
NODE=node
command -v node >/dev/null || NODE='ELECTRON_RUN_AS_NODE=1 "/Applications/Visual Studio Code.app/Contents/MacOS/Code"'
eval "$NODE tests/run.mjs" | tail -3
bash tools/make_app.sh
echo "Start it with:  cd $DEST/fold-lab && $NODE serve.mjs   then open http://localhost:8008/"
