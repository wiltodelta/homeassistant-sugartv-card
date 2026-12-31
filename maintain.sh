#!/usr/bin/env bash
# Deterministic two-tier quality gate for homeassistant-sugartv-card.
# Modes:
#   ./maintain.sh            fast commit gate (Prettier, Rollup build, Vitest; OSV audit if lockfile changed)
#   ./maintain.sh --release  full release gate (or GATE_RELEASE=1): adds unconditional fix-aware OSV lockfile audit
#   ./maintain.sh --deps     dependency freshness + full fix-aware OSV lockfile audit

set -euo pipefail
cd "$(dirname "$0")"

MODE="commit"
for arg in "$@"; do
  case "$arg" in
    --release) MODE="release" ;;
    --deps) MODE="deps" ;;
    *) echo "usage: $0 [--release|--deps]" >&2; exit 2 ;;
  esac
done
if [ "${GATE_RELEASE:-0}" = "1" ]; then
  MODE="release"
fi

run_fix_aware_audit() {
  if [ -x "$HOME/.claude/bin/audit-lockfile.py" ]; then
    "$HOME/.claude/bin/audit-lockfile.py" osv package-lock.json
    return
  fi
  command -v osv-scanner >/dev/null 2>&1 ||
    { echo "error: osv-scanner is not installed (brew install osv-scanner)" >&2; exit 1; }
  python3 -B - <<'PY'
import json
import subprocess
import sys

proc = subprocess.run(
    ["osv-scanner", "scan", "source", "--format", "json", "--lockfile=package-lock.json"],
    capture_output=True,
    text=True,
)
if proc.returncode not in (0, 1):
    sys.stderr.write(proc.stderr or proc.stdout)
    sys.exit(2)
data = json.loads(proc.stdout) if proc.stdout.strip() else {"results": []}
fixable = 0
for res in data.get("results") or []:
    for pkg in res.get("packages") or []:
        name = (pkg.get("package") or {}).get("name", "")
        ver = (pkg.get("package") or {}).get("version", "")
        by_id = {v["id"]: v for v in pkg.get("vulnerabilities") or [] if "id" in v}
        for grp in pkg.get("groups") or []:
            fixes = sorted(
                {
                    ev["fixed"]
                    for vid in grp.get("ids") or []
                    for aff in (by_id.get(vid, {}).get("affected") or [])
                    if not (aff.get("package") or {}).get("name") or (aff["package"]["name"].lower() == name.lower())
                    for rng in (aff.get("ranges") or [])
                    for ev in (rng.get("events") or [])
                    if ev.get("fixed")
                }
            )
            tag = "BLOCK" if fixes else "REPORT"
            if fixes:
                fixable += 1
            fix_text = f"fixed in {', '.join(fixes)}" if fixes else "no fix available"
            print(f"[{tag}] {name} {ver} - {(grp.get('ids') or ['?'])[0]} ({fix_text})")
if fixable:
    sys.exit(1)
PY
}

if [ "$MODE" = "deps" ]; then
  npm outdated || true
  run_fix_aware_audit
  exit 0
fi

if [ ! -d node_modules ]; then
  npm ci
fi

npx prettier --check .
npm run build
npm test

lock_changed=0
if ! git diff --quiet HEAD -- package-lock.json package.json 2>/dev/null; then
  lock_changed=1
fi
if [ "$MODE" = "release" ] || [ "$lock_changed" -eq 1 ]; then
  run_fix_aware_audit
fi
