# Verified releases on NexNodo

The operator enables this on the VPS. Merging a PR alone cannot install it. The server polls the public repository and only stages a commit when the latest **Verify Yai** push run for that exact main SHA succeeded. No SSH key or Twilio password goes into GitHub. Review who can change main, the workflow and the app before enabling automatic releases. A merged application can access the production credentials at runtime.

## 1. Inspect the current installation

Work from a separate, reviewed checkout of this repository. Keep the existing checkout and the live environment file at `/opt/yai-voice-npc`. Run the report with permission to read the checkout. It prints no secret values.

```bash
bash deploy/preflight.sh
```

Inspect any local changes on the host. Reconcile intended behavior before proceeding. Keep `.env` out of Git. Confirm Node 22 or 24 at `/usr/bin/node`, npm, bash, git, jq, curl, flock and sudo. Review the live unit privately. The example assumes the current service is called `yai-voice-npc.service` and systemd reads `/opt/yai-voice-npc/.env`. Check the existing file contains production mode, loopback host, port 28100, correct provider settings and signature verification. Review each language’s greeting for AI disclosure. The shared `WELCOME_GREETING` is retired. See `DEPLOY.md` for optional overrides. Only turn on `TRUST_PROXY` if the local reverse proxy sets X-Real-IP itself.

## 2. Stage an isolated release

Use fresh, separate system accounts. Confirm the names and directories are unused before first installation. Leave the private environment file readable only by its owner. Systemd loads it for the runtime. The build user must have no read access to it.

```bash
sudo useradd --system --user-group --home-dir /opt/yai-releases --no-create-home --shell /usr/sbin/nologin yai-build
sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin yai-run
sudo install -d -o yai-build -g yai-build -m 755 /opt/yai-releases
sudo install -D -m 755 deploy/update.sh /usr/local/libexec/yai-update
sudo -Hu yai-build /usr/local/libexec/yai-update --check
sudo -Hu yai-build /usr/local/libexec/yai-update --init
sudo -u yai-run test -r /opt/yai-releases/current/dist/index.js
```

Initialization builds with locked dependencies, runs tests and checks the production bundle without live keys. It does not restart the service. Verify the staged SHA with `readlink /opt/yai-releases/current`.

## 3. First cutover during an idle window

Confirm no calls are in progress. Use a unique new drop-in filename and preserve any existing overrides. The first migration uses the previous systemd setup as the recovery path.

```bash
sudo install -D -m 644 deploy/release.conf /etc/systemd/system/yai-voice-npc.service.d/90-yai-release.conf
sudo systemctl daemon-reload
sudo systemctl restart yai-voice-npc.service
curl -fsS --retry 5 --retry-connrefused http://127.0.0.1:28100/health |
  jq -e --arg sha "$(readlink /opt/yai-releases/current)" '.ok and .service == "yai" and .revision == $sha'
curl -fsS https://yai.sydear.space/health | jq '{ok,service,revision}'
```

If the first migration fails, stop the updater if enabled, move only the newly installed drop-in aside, reload systemd and restart the original service. Recheck health. Never overwrite the old checkout.

```bash
sudo mv /etc/systemd/system/yai-voice-npc.service.d/90-yai-release.conf /etc/systemd/system/yai-voice-npc.service.d/90-yai-release.conf.disabled
sudo systemctl daemon-reload
sudo systemctl restart yai-voice-npc.service
curl -fsS http://127.0.0.1:28100/health
```

On success, test the browser call and a short phone call when the number is ready. Follow the [rehearsal](../README.md#rehearse-a-call). Inspect the first audio timings and verify that the new release is actually serving the page.

## 4. Optional timer and recovery

After a successful cutover, use `sudo visudo -f /etc/sudoers.d/yai-build` to grant this exact restart only.

```text
yai-build ALL=(root) NOPASSWD: /usr/bin/systemctl restart yai-voice-npc.service
```

Keep the systemd unit, drop-in, updater and sudoers file owned by root. The app must run as the dedicated unprivileged runtime user. Do not grant permission to edit units or to restart arbitrary services.

```bash
sudo visudo -c
sudo install -m 644 deploy/yai-update.service deploy/yai-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now yai-update.timer
systemctl list-timers yai-update.timer
```

The timer checks every five minutes. A new release waits for zero reserved calls, including reconnect grace. A call can still arrive between that check and a restart. Schedule cutovers outside busy times. A failed health check switches back to the previous release and creates `PAUSED`. Check `journalctl -u yai-update.service` for failures. If rollback itself fails, follow the first migration recovery steps.

To roll back a later healthy release manually during an idle window, run `sudo -Hu yai-build /usr/local/libexec/yai-update --rollback`. This pauses automatic deployment. Remove `/opt/yai-releases/PAUSED` only after fixing the cause and confirming the intended main SHA. Periodically review disk space. Keep the current and previous release directories for recovery.

Freeze immediately upon submitting with `sudo systemctl disable --now yai-update.timer` and check that no update job is running. The example service also skips automatic updates starting 26 January 2027 at 01:00 UTC (08:00 Bangkok). Keep the number, hosting, model access and credits available through the end of judging on 17 February 2027 at 08:00 Bangkok.
