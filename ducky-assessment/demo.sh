#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# ducky — Live Demo Script
# Run this during your 2-minute pitch at the 1:05 mark.
# Each step is numbered. Press ENTER to advance.
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail

BOLD='\033[1m'
DIM='\033[2m'
CYAN='\033[0;36m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
RESET='\033[0m'

DEMO_DIR="$(cd "$(dirname "$0")" && pwd)"

pause() {
  echo ""
  echo -e "${DIM}── press ENTER to continue ──${RESET}"
  read -r
}

banner() {
  echo ""
  echo -e "${CYAN}${BOLD}[$1]${RESET} ${BOLD}$2${RESET}"
  echo -e "${DIM}$3${RESET}"
  echo ""
}

clear

echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
echo -e "${BOLD}  ducky — Live Demo                                   ${RESET}"
echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
echo ""
echo -e "  Project: ${CYAN}${DEMO_DIR}${RESET}"
echo ""

# Clean up any previous session so demo starts fresh
ducky stop --dir "$DEMO_DIR" 2>/dev/null || true
rm -f "$DEMO_DIR/ducky-report.json"
rm -rf "$DEMO_DIR/.ducky"

# Prepare a Claude projects sub-directory so the filesystem watcher
# has a valid base path to watch before ducky starts.
CLAUDE_DEMO_DIR="${HOME}/.claude/projects/ducky-live-demo"
mkdir -p "$CLAUDE_DEMO_DIR"
# Remove any leftover files from a previous run so only new events fire
rm -f "$CLAUDE_DEMO_DIR"/*.jsonl

pause

# ── Step 1: Start ─────────────────────────────────────────────────────────────
banner "STEP 1 / 4" "ducky start" "Begin passive tracking of AI tool signals"

echo -e "${BOLD}$ ducky start${RESET}"
echo ""
ducky start --dir "$DEMO_DIR"

pause

# ── Step 2: Simulate work ─────────────────────────────────────────────────────
banner "STEP 2 / 4" "Simulating AI activity..." "Writing 3 Claude interactions — filesystem watcher will capture each one"

echo -e "  Trackers active:"
echo -e "  ${DIM}• Filesystem watcher — watching ~/.cursor, ~/.claude, ~/.codex${RESET}"
echo -e "  ${DIM}• Process sampler    — polling ps aux every 5 seconds${RESET}"
echo -e "  ${DIM}• Shell history      — tailing ~/.zsh_history${RESET}"
echo -e "  ${DIM}• Git watcher        — watching .git/COMMIT_EDITMSG${RESET}"
echo -e "  ${DIM}• Network probe      — polling lsof for AI process connections${RESET}"
echo -e "  ${DIM}• SQLite reader      — snapshotted Cursor AI tracking DB at start${RESET}"
echo ""

for event_num in 1 2 3; do
  sleep 2
  # Write a new .jsonl file — triggers a file_added event in the filesystem watcher
  printf '{"role":"assistant","content":"demo interaction %d","ts":"%s"}\n' \
    "$event_num" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    > "${CLAUDE_DEMO_DIR}/interaction-${event_num}.jsonl"
  printf "  ${GREEN}✓${RESET} Event ${BOLD}%d/3${RESET} captured — Claude Code interaction\n" "$event_num"
done

sleep 1
printf "  ${GREEN}All 3 events logged.${RESET}\n"

pause

# ── Step 3: Status ────────────────────────────────────────────────────────────
banner "STEP 3 / 4" "ducky status" "Live statistics from the running session"

echo -e "${BOLD}$ ducky status${RESET}"
echo ""
ducky status --dir "$DEMO_DIR"

pause

# ── Step 4: Stop + Report ─────────────────────────────────────────────────────
banner "STEP 4 / 4" "ducky stop" "Stop daemon, generate ducky-report.json"

echo -e "${BOLD}$ ducky stop${RESET}"
echo ""
ducky stop --dir "$DEMO_DIR"

echo ""
echo -e "${BOLD}─── Report preview ──────────────────────────────────────${RESET}"
echo ""

# Show the most compelling fields from the report
python3 - "$DEMO_DIR/ducky-report.json" <<'PYEOF'
import json, sys
report = json.load(open(sys.argv[1]))
m  = report['metadata']
s  = report['tracking']['summary']
sq = report['tracking']['sqlite']
pr = report['tracking']['processes']

print(f"  Session ID    : {m['sessionId']}")
print(f"  Duration      : {m['durationSeconds']}s")
print(f"  Tools detected: {', '.join(s['aiToolsDetected']) or 'none'}")
print(f"  AI events est.: {s['estimatedAIInteractions']}")
print(f"  Intensity     : {s['sessionIntensityEventsPerHour']} events/hour")
print()
if sq['available']:
    print(f"  Cursor AI DB")
    print(f"    rows at start : {sq['startRowCount']}")
    print(f"    rows at stop  : {sq['stopRowCount']}")
    print(f"    net new rows  : {sq['netNewRows']}  ← direct AI code-generation events")
    print()
if pr['runtimeSeconds']:
    print(f"  Process runtimes:")
    for tool, secs in pr['runtimeSeconds'].items():
        print(f"    {tool:<14}: {secs}s")
PYEOF

echo ""
echo -e "${DIM}Full report: ${DEMO_DIR}/ducky-report.json${RESET}"
echo ""
echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
echo -e "  ${GREEN}${BOLD}Demo complete.${RESET}"
echo -e "  ducky does not penalize AI use."
echo -e "  It reveals how a developer thinks with it."
echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
echo ""

# Clean up the demo interaction files we created
rm -rf "$CLAUDE_DEMO_DIR"
