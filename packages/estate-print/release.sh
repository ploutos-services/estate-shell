#!/bin/bash
# Build the package @ploutosservices/estate-print from estate/print. The package's CSS and JS are those files with their
# comments removed and one licence line added; nothing else changes.
#   release.sh <out-dir>         build the package folder; github.com/ploutos-services/estate-print holds it
set -euo pipefail
OUT=${1:?usage: release.sh <out-dir>}
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/../.." && pwd)
ESBUILD=${ESBUILD:-esbuild}
VERSION=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['version'])" "$HERE/package/package.json")
# The stamp: the commit of the source this copy is built from. A source file with an uncommitted
# change has no commit to name, so the build refuses.
if ! git -C "$ROOT" diff --quiet HEAD -- estate/print packages/estate-print; then
  echo "estate-print-release: estate-print.css, estate-print.js or estate-print-check.html has an uncommitted change, so the copy has no source commit to carry — commit it, then build" >&2; exit 1
fi
SOURCE=$(git -C "$ROOT" log -1 --format=%h -- estate/print packages/estate-print)
BANNER="/*! @ploutosservices/estate-print $VERSION | source $SOURCE | Apache-2.0 | see NOTICE */"

rm -rf "$OUT"; mkdir -p "$OUT/print"
cp "$HERE/package/"{package.json,LICENSE,NOTICE} "$OUT/"
# The README without its first line (the owner comment).
cat "$HERE/package/README.md" > "$OUT/README.md"

# esbuild keeps code and drops comments (no minify: the published files stay readable).
"$ESBUILD" "$ROOT/estate/print/estate-print.css" --loader:.css=css --log-level=warning --banner:css="$BANNER" > "$OUT/print/estate-print.css"
"$ESBUILD" "$ROOT/estate/print/estate-print.js" --log-level=warning --banner:js="$BANNER" > "$OUT/print/estate-print.js"

# The example: the check page without its internal comment, linking the stylesheet beside it (on the CDN it reaches
# it through the title bar's import).
python3 - "$ROOT/estate/print/index.html" "$OUT/print/example.html" <<'PY'
import re, sys
s = open(sys.argv[1]).read()
s = re.sub(r'\s*<!--.*?-->', '', s, flags=re.S)
for a, b in (('<title>estate-print check</title>', '<title>estate-print example</title>'),
             ('href="../titlebar/titlebar.css"', 'href="estate-print.css"')):
    if a not in s:
        sys.exit('estate-print-release: the check page no longer holds ' + a + ' - update this script, then build')
    s = s.replace(a, b)
open(sys.argv[2], 'w').write(s)
PY

echo "built $OUT ($VERSION)"
