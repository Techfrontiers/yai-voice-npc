#!/usr/bin/env bash
# Exercise the actual updater with isolated local fixtures. No network or systemd.
set -euo pipefail
base=$(cd "$(dirname "$0")/.." && pwd)
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
export YAI_RELEASE_DIR="$temp/releases" STATE="$temp/state"
mkdir "$YAI_RELEASE_DIR" "$STATE" "$temp/bin"
export PATH="$temp/bin:$PATH"
unset YAI_FREEZE_UTC CLONE_SHA CHECK_SHA
export SHA_A=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export SHA_B=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
export SHA_C=cccccccccccccccccccccccccccccccccccccccc
export HEAD_SHA="$SHA_A" VERIFIED=success BUSY=0 FAIL_START=""
cat > "$temp/bin/git" <<'SH'
#!/usr/bin/env bash
case "$1" in
  ls-remote) echo "$HEAD_SHA" ;;
  clone) mkdir -p "${!#}/dist"; touch "${!#}/dist/index.js" ;;
  -C) echo "${CLONE_SHA:-$HEAD_SHA}" ;;
  *) exit 3 ;;
esac
SH
cat > "$temp/bin/curl" <<'SH'
#!/usr/bin/env bash
case "${!#}" in
  https://api.github.com/*)
    printf '{"workflow_runs":[{"head_sha":"%s","event":"push","head_branch":"main","status":"completed","conclusion":"%s"}]}' "${CHECK_SHA:-$HEAD_SHA}" "$VERIFIED" ;;
  http://127.0.0.1:28100/health)
    printf '{"ok":true,"service":"yai","activeCalls":%s,"revision":"%s"}' "$BUSY" "$(cat "$STATE/live")" ;;
  *) exit 3 ;;
esac
SH
cat > "$temp/bin/sudo" <<'SH'
#!/usr/bin/env bash
[[ "$*" == "-n /usr/bin/systemctl restart yai-voice-npc.service" ]] || exit 17
sha=$(readlink current)
echo "$sha" >> "$STATE/restarts"
if [[ "$sha" == "$FAIL_START" ]]; then echo wrong > "$STATE/live"; else echo "$sha" > "$STATE/live"; fi
SH
for tool in sleep npm node; do printf '#!/bin/sh\nexit 0\n' > "$temp/bin/$tool"; done
chmod +x "$temp"/bin/*
update() { bash "$base/deploy/update.sh" "$1"; }
reject() {
  if update "$1"; then echo "Expected $1 to fail" >&2; exit 1; fi
}
current() { readlink "$YAI_RELEASE_DIR/current"; }
update --check
[[ ! -e "$YAI_RELEASE_DIR/current" ]]
VERIFIED=failure reject --init
CHECK_SHA=$SHA_B reject --init
CLONE_SHA=$SHA_B reject --init
update --init
[[ $(current) == "$SHA_A" && ! -e "$STATE/restarts" ]]
echo "$SHA_A" > "$STATE/live"
HEAD_SHA=$SHA_B
YAI_FREEZE_UTC=2000-01-01T00:00:00Z update --apply
[[ $(current) == "$SHA_A" && ! -e "$STATE/restarts" ]]
BUSY=1 update --apply
[[ $(current) == "$SHA_A" && ! -e "$STATE/restarts" ]]
update --apply
[[ $(current) == "$SHA_B" && $(cat "$STATE/live") == "$SHA_B" ]]
update --apply
[[ $(wc -l < "$STATE/restarts") == 1 ]]
update --rollback
[[ $(current) == "$SHA_A" && -f "$YAI_RELEASE_DIR/PAUSED" ]]
update --apply
[[ $(current) == "$SHA_A" ]]
rm "$YAI_RELEASE_DIR/PAUSED"
HEAD_SHA=$SHA_C
FAIL_START=$SHA_C reject --apply
[[ $(current) == "$SHA_A" && $(cat "$STATE/live") == "$SHA_A" ]]
[[ -f "$YAI_RELEASE_DIR/PAUSED" && $(wc -l < "$STATE/restarts") == 4 ]]
[[ $(readlink "$YAI_RELEASE_DIR/previous") == "$SHA_B" ]]
echo "Release checks passed."
