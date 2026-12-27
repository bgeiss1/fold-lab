#!/usr/bin/env bash
# Copies the student pages into a folder for GitHub Pages. Leaves out the lesson dashboard
# (admin.html, js/admin.js), the exercise editor, the local server, the tests, the data scripts and every backup.
#   bash tools/build_pages.sh _site            (NOINDEX=1 asks search engines not to list it)
set -euo pipefail
out=${1:-_site}
cd "$(dirname "$0")/.."
rm -rf "$out" && mkdir -p "$out/data" "$out/js"

for f in index.html lesson.html tool.html; do cp "$f" "$out/"; done
cp -R css vendor "$out/"
[ -d img ] && mkdir -p "$out/img" && find img -maxdepth 1 -type f ! -name "*.md" -exec cp {} "$out/img/" \;
for f in js/*.js; do [ "$f" = js/admin.js ] || cp "$f" "$out/js/"; done
cp -R js/fold "$out/js/"
cp data/lessons.json data/run.json data/msa.json "$out/data/"
cp -R data/af3 data/files "$out/data/"

# the tool exercises and their practice terminal, without the exercise editor
mkdir -p "$out/practice/js" "$out/practice/css"
cp practice/index.html "$out/practice/"
cp -R practice/engine practice/scenarios practice/tutorials "$out/practice/"
for f in practice/js/*.js; do case "$f" in */admin*.js) ;; *) cp "$f" "$out/practice/js/" ;; esac; done
for f in practice/css/*.css; do [ "$f" = practice/css/admin.css ] || cp "$f" "$out/practice/css/"; done

if [ "${NOINDEX:-}" = 1 ]; then
  perl -pi -e 's#<head>#<head>\n<meta name="robots" content="noindex, nofollow">#' "$out"/*.html "$out"/practice/*.html
fi
touch "$out/.nojekyll"
echo "built $out: $(find "$out" -type f | wc -l | tr -d ' ') files, $(du -sh "$out" | cut -f1)"
