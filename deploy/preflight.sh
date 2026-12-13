#!/usr/bin/env bash
# Read-only report for the current Yai installation. Never print env values.
set -euo pipefail
cd /opt/yai-voice-npc
echo "Checkout $(git rev-parse --short=12 HEAD)"
if [[ -n "$(git status --porcelain --untracked-files=normal)" ]]; then
  echo "Local changes present. Reconcile them on the host before cutover."
else
  echo "Clean checkout"
fi
if [[ -r .env ]]; then
  echo "Environment file mode $(stat -c '%a' .env)"
  if grep -Eq '^[[:space:]]*WELCOME_GREETING(_TH|_EN)?=' .env; then echo "Review custom greeting on host"; fi
else
  echo "Environment file missing or not readable by this user"
fi
echo "Node $(node -v)"
systemctl is-active yai-voice-npc.service
curl -fsS --max-time 4 http://127.0.0.1:28100/health | node -e '
  const h = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (h.ok !== true || h.service !== "yai") process.exit(1);
  console.log("Healthy Yai process");
  console.log("Reserved calls", Number.isInteger(h.activeCalls) ? h.activeCalls : "unknown");
  console.log("Release", /^[a-f0-9]{40}$/.test(h.revision) ? h.revision.slice(0,12) : "unversioned");'
