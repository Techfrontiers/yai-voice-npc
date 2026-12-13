#!/usr/bin/env bash
# Install a reviewed copy outside the checkout. Run as yai-build, never as root.
set -euo pipefail
umask 022
export GIT_TERMINAL_PROMPT=0
repo=Techfrontiers/yai-voice-npc
remote="https://github.com/$repo.git"
root=${YAI_RELEASE_DIR:-/opt/yai-releases}
mode=${1:---check}
case "$mode" in --check|--init|--apply|--rollback) ;; *) echo "Unknown update mode" >&2; exit 2 ;; esac
[[ $EUID != 0 ]] || { echo "Use the unprivileged build user" >&2; exit 2; }
[[ "$root" = /* && -d "$root" && -O "$root" ]] || { echo "Check release directory and owner" >&2; exit 2; }
cd "$root"
exec 9>.lock
flock -n 9 || { echo "Another update is in progress"; exit 1; }

health() { curl -fsS --max-time 3 http://127.0.0.1:28100/health; }
idle() { health | jq -e '.ok == true and .service == "yai" and .activeCalls == 0' >/dev/null; }
ready() {
  local i
  for i in {1..10}; do
    if health 2>/dev/null | jq -e --arg sha "$1" \
        '.ok == true and .service == "yai" and .revision == $sha' >/dev/null; then
      return 0
    fi
    sleep 1
  done
  return 1
}
swap() {
  ln -s -- "$1" ".$2-$$"
  mv -Tf -- ".$2-$$" "$2"
}
restart() {
  sudo -n /usr/bin/systemctl restart yai-voice-npc.service
}
valid_release() {
  [[ "$1" =~ ^[0-9a-f]{40}$ && -f "$1/dist/index.js" && -f "$1/dist/REVISION" && $(cat "$1/dist/REVISION") == "$1" ]]
}
tip() { git ls-remote --exit-code "$remote" refs/heads/main | cut -f1; }
current=$(readlink current || true)
if [[ "$mode" == --apply && -f PAUSED ]]; then echo "Automatic releases paused"; exit 0; fi
if [[ "$mode" == --apply && -n "${YAI_FREEZE_UTC:-}" ]]; then
  freeze=$(date -u --date="$YAI_FREEZE_UTC" +%s)
  if (( $(date -u +%s) >= freeze )); then echo "Submission frozen"; exit 0; fi
fi
if [[ "$mode" == --rollback ]]; then
  target=$(readlink previous)
  valid_release "$target" || { echo "Missing previous build" >&2; exit 1; }
else
  target=$(tip)
  [[ "$target" =~ ^[0-9a-f]{40}$ ]] || exit 1
  echo "Current ${current:-none}, main $target"
  if [[ "$mode" == --apply && "$target" == "$current" ]]; then exit 0; fi
  url="https://api.github.com/repos/$repo/actions/workflows/verify.yml/runs?branch=main&event=push&head_sha=$target&per_page=1"
  if ! curl -fsS --max-time 20 "$url" | jq -e --arg sha "$target" '
    .workflow_runs[0] | .head_sha == $sha and .event == "push" and .head_branch == "main"
    and .status == "completed" and .conclusion == "success"' >/dev/null; then
    echo "Waiting for a successful main push run for $target" >&2
    exit 1
  fi
  echo "Verification passed for $target"
  if [[ "$mode" == --check ]]; then exit 0; fi
  if [[ "$mode" == --init ]]; then
    [[ ! -e current && ! -L current ]] || { echo "Already initialized" >&2; exit 1; }
  else
    valid_release "$current" || { echo "Initialize releases first" >&2; exit 1; }
  fi
  if ! valid_release "$target"; then
    [[ ! -e "$target" && ! -L "$target" ]] || exit 1
    stage=$(mktemp -d "$root/.build-XXXXXXXX")
    trap 'rm -rf -- "$stage"' EXIT
    git clone --quiet --depth 1 --single-branch --branch main "$remote" "$stage"
    [[ $(git -C "$stage" rev-parse HEAD) == "$target" ]] || { echo "Main moved during clone"; exit 1; }
    (
      cd "$stage"
      npm ci --include=dev --ignore-scripts --no-audit --no-fund
      npm run typecheck
      npm test
      npm run build
      npm prune --omit=dev --ignore-scripts --no-audit --no-fund
      printf '%s\n' "$target" > dist/REVISION
      node scripts/smoke.mjs
    )
    chmod 755 "$stage"
    mv -T -- "$stage" "$target"
    trap - EXIT
  fi
  valid_release "$target"
  [[ $(tip) == "$target" ]] || { echo "Main advanced, deferring"; exit 1; }
  if [[ "$mode" == --init ]]; then
    swap "$target" current
    echo "Initial release staged. No running service was changed."
    exit 0
  fi
fi

valid_release "$current" || exit 1
if [[ "$mode" == --apply ]]; then
  [[ ! -f PAUSED ]] || exit 0
  if ! idle; then echo "Call in progress or health unavailable, deferring"; exit 0; fi
else
  touch PAUSED
  if ! idle; then echo "Cannot confirm idle service, use the recovery instructions" >&2; exit 1; fi
fi
# Leave a recovery pointer even if the updater is interrupted mid-switch.
old_previous=$(readlink previous || true)
swap "$current" previous
swap "$target" current
if restart && ready "$target"; then
  echo "Serving $target"
else
  echo "Health check failed, restoring $current and pausing releases" >&2
  touch PAUSED
  swap "$current" current
  if valid_release "$old_previous"; then swap "$old_previous" previous; else rm -f previous; fi
  if ! restart || ! ready "$current"; then echo "RESTORE FAILED, check systemd immediately" >&2; fi
  exit 1
fi
