#!/bin/bash
# Build the package @ploutosservices/estate-table from estate/table and this folder. The package's CSS and JS are those
# files with their comments removed and one licence line added; nothing else changes.
#   release.sh <out-dir>         build the package folder
set -euo pipefail
OUT=${1:?usage: release.sh <out-dir>}
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/../.." && pwd)
ESBUILD=${ESBUILD:-esbuild}
VERSION=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['version'])" "$HERE/package/package.json")
# The stamp: the commit of the source this copy is built from. A
# source file with an uncommitted change has no commit to name, so the build refuses.
if ! git -C "$ROOT" diff --quiet HEAD -- estate/table packages/estate-table; then
  echo "estate-table-release: estate-table.css, estate-table.js or estate-table-react.js has an uncommitted change, so the copy has no source commit to carry — commit it, then build" >&2; exit 1
fi
SOURCE=$(git -C "$ROOT" log -1 --format=%h -- estate/table packages/estate-table)

# Two checks before anything is copied (estate-table.md §The files, §Every name).
# (i) The script's pure functions sit between two marked comments; estate-table-core.js holds that block byte for byte
#     (followed by its export tail), and so does the React renderer, estate-table-react.js. A difference means one was
#     edited without the others.
python3 - "$HERE/estate-table-core.js" "$ROOT/estate/table/estate-table.js" "$HERE/estate-table-react.js" <<'PY'
import sys
core = open(sys.argv[1]).read()
head = core[:core.index('  /* ==== core: exports')].rstrip('\n')
for f in sys.argv[2:]:
    js = open(f).read()
    a, b = js.index('  /* ==== core: begin'), js.index('  /* ==== core: end ==== */') + len('  /* ==== core: end ==== */')
    if js[a:b] != head:
        sys.exit('estate-table-release: the core block in ' + f.rsplit('/', 1)[-1] + ' differs from estate-table-core.js - make them the same, then build')
PY
# (ii) Every estate- class the three files write or draw and every --estate-table-/--estate-tint- variable the
#      stylesheet declares is in the specification's first list, and nothing is listed that the files do not hold.
python3 - "$ROOT/estate/table/estate-table.css" "$ROOT/estate/table/estate-table.js" "$HERE/estate-table.md" "$HERE/estate-table-react.js" <<'PY'
import re, sys
css, js, md, rx = (open(f).read() for f in sys.argv[1:5])
names = lambda src: set(m.group(0) for m in re.finditer(r'(?<![-\w])estate-[a-z][a-z-]*[a-z]', src))
files = (names(css) | names(js) | names(rx)) - {'estate-row', 'estate-icons', 'estate-table-core', 'estate-table-check', 'estate-table-react', 'estate-table-estate'}   # the counter, the icon set, four file names
a, b = md.index('**In the files - classes'.replace('-', '\u2014')), md.index('**In the files - variables'.replace('-', '\u2014'))
tick = chr(96)
spec = set(re.findall(r'^\| ' + tick + r'(estate-[a-z-]+)' + tick + r' \|', md[a:b], re.M))
vars_ = set(re.findall(r'--estate-(?:table|tint)-[a-z-]+', css))
c, d = md.index('**In the files - variables'.replace('-', '\u2014')), md.index('**In the files - attributes'.replace('-', '\u2014'))
specv = set(re.findall(tick + r'(--estate-(?:table|tint)-[a-z-]+)', md[c:d]))
bad = [('class in the files, not in the index', files - spec), ('class in the index, not in the files', spec - files),
       ('variable in the files, not in the index', vars_ - specv), ('variable in the index, not in the files', specv - vars_)]
bad = [(k, sorted(v)) for k, v in bad if v]
if bad:
    for k, v in bad: print('estate-table-release: ' + k + ': ' + ', '.join(v), file=sys.stderr)
    sys.exit('estate-table-release: the index (estate-table.md, Every name) and the files disagree - fix the one that is wrong, then build')
PY
BANNER="/*! @ploutosservices/estate-table $VERSION | source $SOURCE | Apache-2.0 | icons: Heroicons (MIT) | see NOTICE */"

rm -rf "$OUT"; mkdir -p "$OUT/table" "$OUT/icons"
cp "$HERE/package/"{package.json,README.md,LICENSE,NOTICE} "$OUT/"
# The specification, as SPEC.md.
cat "$HERE/estate-table.md" > "$OUT/SPEC.md"

# esbuild keeps code and drops comments (no minify: the published files stay readable).
"$ESBUILD" "$ROOT/estate/table/estate-table.css" --loader:.css=css --log-level=warning --banner:css="$BANNER" > "$OUT/table/estate-table.css"
"$ESBUILD" "$ROOT/estate/table/estate-table.js" --log-level=warning --banner:js="$BANNER" > "$OUT/table/estate-table.js"
# The React renderer: one ES module, React and react-dom left as the page's imports.
"$ESBUILD" "$HERE/estate-table-react.js" --log-level=warning --banner:js="$BANNER" > "$OUT/table/estate-table-react.js"

# The example: the check page without its internal comment.
python3 - "$HERE/estate-table-check.html" "$OUT/table/example.html" <<'PY'
import re, sys
s = open(sys.argv[1]).read()
s = re.sub(r'\s*<!--.*?-->', '', s, flags=re.S)
s = s.replace('../../estate/table/', '')   # in the package the page sits beside the files
s = s.replace('<title>Estate table check</title>', '<title>estate-table example</title>')
open(sys.argv[2], 'w').write(s)
PY

# The same tables under React (the page that earned the rewriting marks), without its internal comment.
python3 - "$HERE/estate-table-check-react.html" "$OUT/table/example-react.html" <<'PY'
import re, sys
s = open(sys.argv[1]).read()
s = re.sub(r'\s*<!--.*?-->', '', s, flags=re.S)
s = s.replace('../../estate/table/', '')   # in the package the page sits beside the files
s = s.replace('<title>Estate table check — the same tables, mounted by React</title>', '<title>estate-table example — under React</title>')
open(sys.argv[2], 'w').write(s)
PY

# The needs page: the declarations that need a package or an address, with its server (comments dropped, as the script's are).
python3 - "$HERE/estate-table-check-needs.html" "$OUT/table/example-needs.html" <<'PY'
import re, sys
s = open(sys.argv[1]).read()
s = re.sub(r'\s*<!--.*?-->', '', s, flags=re.S)
s = s.replace('../../estate/table/', '')   # in the package the page sits beside the files
s = s.replace('<title>Estate table check — the declarations that need something</title>', '<title>estate-table example — with a workbook writer and a server</title>')
open(sys.argv[2], 'w').write(s)
PY
# The needs page's tables under the React renderer, without its internal comment.
python3 - "$HERE/estate-table-check-needs-react.html" "$OUT/table/example-needs-react.html" <<'PY'
import re, sys
s = open(sys.argv[1]).read()
s = re.sub(r'\s*<!--.*?-->', '', s, flags=re.S)
s = s.replace('../../estate/table/', '')   # in the package the page sits beside the files
s = s.replace('<title>Estate table check — the declarations that need something, under the React renderer</title>', '<title>estate-table example — with a workbook writer and a server, under React</title>')
open(sys.argv[2], 'w').write(s)
PY
"$ESBUILD" "$HERE/estate-table-check-needs-server.js" --log-level=warning --banner:js="$BANNER" > "$OUT/table/example-needs-server.js"

# Only the icons the stylesheet draws, each without its head comment (an icon's comment may name where it came from).
for i in sort sort-up sort-down copy copied code failed search previous next excel; do
  sed -E 's/<!--.*-->//' "$ROOT/estate/icons/$i.svg" | sed '/^[[:space:]]*$/d' > "$OUT/icons/$i.svg"
done

# Every file a page links must be in the package.
python3 - "$OUT/table" <<'PY'
import glob, os, re, sys
bad = []
for page in sorted(glob.glob(sys.argv[1] + '/*.html')):
    s = open(page).read()
    links = re.findall(r'<(?:link|script)\b[^>]*?\b(?:href|src)="([^"]+)"', s) + re.findall(r"(?:from|import\()\s*'(\.[^']+)'", s)
    if not links: bad.append(os.path.basename(page) + ' links nothing')
    bad += [os.path.basename(page) + ' links ' + l for l in links
            if not l.startswith('https://') and not os.path.isfile(os.path.join(sys.argv[1], l))]
if bad: sys.exit('estate-table-release: not in the package: ' + '; '.join(bad))
PY

echo "built $OUT ($VERSION)"
