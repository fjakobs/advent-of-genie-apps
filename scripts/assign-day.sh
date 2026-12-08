#!/usr/bin/env bash
# Gives an unpublished app its day number, as the last step before publishing.
# Run on the app's branch (app/<slug>) after rebasing it onto main:
#   scripts/assign-day.sh <slug> <day>
# It moves apps/<slug>/ to day-NN/, renames the bundle and resource names (aogc-<slug> -> aogc-day-NN,
# aogc_<slug_> -> aogc_day_NN), titles the README and prompts.md "Day N", sets the in-app header day,
# and adds the row to the root README table. It doesn't commit; review with `git diff --stat` first.
set -euo pipefail

slug=${1:?usage: assign-day.sh <slug> <day>}
day=${2:?usage: assign-day.sh <slug> <day>}
nn=$(printf %02d "$day")
src=apps/$slug
dst=day-$nn

[ -d "$src" ] || { echo "no $src on this branch" >&2; exit 1; }
[ ! -e "$dst" ] || { echo "$dst already exists" >&2; exit 1; }
git mv "$src" "$dst"
rmdir apps 2>/dev/null || true

python3 -I - "$dst" "$slug" "$day" <<'EOF'
import pathlib, re, sys
dst, slug, day = pathlib.Path(sys.argv[1]), sys.argv[2], int(sys.argv[3])
nn = f"{day:02d}"
under = slug.replace("-", "_")
skip_names = {"conversation.json", "prompts.md", "pnpm-lock.yaml", "package-lock.json"}
binary = re.compile(r"\.(png|jpe?g|webp|gif|svg|ico|bin|woff2?|ttf|mp3|wav|glb)$", re.I)

def edit(path, fn):
    text = path.read_text()
    new = fn(text)
    if new != text:
        path.write_text(new)
        print(f"  {path}")

print("Renamed resources and set the header day in:")
for p in sorted(dst.rglob("*")):
    if not p.is_file() or p.name in skip_names or binary.search(p.name) or "/attachments/" in str(p) or "/node_modules/" in str(p):
        continue
    try:
        p.read_text()
    except UnicodeDecodeError:
        continue
    def fn(t):
        t = re.sub(rf"\baogc-{re.escape(slug)}\b", f"aogc-day-{nn}", t)
        t = re.sub(rf"\baogc_{re.escape(under)}\b", f"aogc_day_{nn}", t)
        t = re.sub(r"DAY \d{2} / 24", f"DAY {nn} / 24", t)          # header label
        t = re.sub(r"(<AdventHeader\b[^>]*\bday=\{)\d+(\})", rf"\g<1>{day}\2", t)  # header prop
        return t
    edit(p, fn)

readme = dst / "README.md"
edit(readme, lambda t: re.sub(r"\A# (?!Day \d+ — )", f"# Day {day} — ", t, count=1))
prompts = dst / "prompts.md"
if prompts.exists():
    edit(prompts, lambda t: re.sub(r"\A# .*? — Prompts", f"# Day {day} — Prompts", t, count=1))

# Root README: insert the row in day order.
title = re.sub(r"^# Day \d+ — ", "", readme.read_text().splitlines()[0])
root = pathlib.Path("README.md")
lines = root.read_text().split("\n")
row = f"| [{nn}]({dst}/) | {title} |"
rows = [i for i, l in enumerate(lines) if re.match(r"^\| \[\d\d\]", l)]
pos = next((i for i in rows if lines[i][3:5] > nn), (rows[-1] + 1) if rows else None)
if pos is None:
    pos = next(i for i, l in enumerate(lines) if l.startswith("|-----|")) + 1
lines.insert(pos, row)
root.write_text("\n".join(lines))
print(f"Added to README.md: {row}")
EOF

echo
echo "Check for day numbers the script can't know about (in-app text, descriptions):"
grep -rn -i -E "\bday[ -]?[0-9]{1,2}\b|DAY [0-9]{2}" "$dst" \
  --exclude=conversation.json --exclude=prompts.md --exclude='*lock*' --exclude-dir=node_modules --exclude-dir=attachments \
  | grep -v -E "aogc[-_]day[-_]$nn|DAY $nn / 24|day=\{$day\}|Day $day — " | head -20 || true
