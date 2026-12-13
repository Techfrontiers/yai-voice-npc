# Deploy Yai on NexNodo

Yai has to answer the phone from the submission deadline (**25 January 2027,
17:00 PT**) until judging ends (**16 February 2027, 17:00 PT**). After you
submit, leave this build running and do not deploy behavior changes. Judges
call a US number; your Twilio balance pays for the call, so the caller is not
billed by us. Keep auto-recharge off.

Check remaining credits and applicable expiry in the Twilio Console. Keep the
number reachable through 17 February 2027 at 08:00 in Bangkok.

## Updating a live server

Use the [verified release guide](deploy/RELEASE.md) for the optional
server-side updater. It stages releases outside the existing checkout.
Leave automatic updates off until you have checked local edits and
tested a manual cutover. The original setup is documented below.

## NexNodo (systemd + nginx)

The box is already prepared. Code lives at `/opt/yai-voice-npc`. nginx
serves `https://yai.sydear.space` and proxies to `127.0.0.1:28100`, including
WebSocket upgrades. Node v24 is installed. Docker is optional.
Before updating a live checkout, compare its revision and working tree to
the release. Reconcile any local edits first. Keep the working service and
its private configuration intact while testing a release elsewhere.
The following commands are for a clean checkout.

```bash
cd /opt/yai-voice-npc
git fetch origin
git checkout main
git pull --ff-only origin main
npm ci --include=dev
npm run build
```

`npm ci --include=dev` keeps `tsx`, which `npm run simulate` needs, even
when `NODE_ENV=production`.

Create or edit `/opt/yai-voice-npc/.env` (never commit it). These values
must be set:

```bash
PORT=28100
HOST=127.0.0.1
PUBLIC_HTTP_URL=https://yai.sydear.space
PUBLIC_WS_URL=wss://yai.sydear.space/ws
NODE_ENV=production
```

Also set `NVIDIA_API_KEY`, `TWILIO_AUTH_TOKEN`, and `ELEVENLABS_VOICE_ID`.
`TWILIO_ACCOUNT_SID` is optional for the phone webhook. The browser call
page below needs it.
`HOST=127.0.0.1` keeps the process off the public interface. nginx is the
only client. Leave `HOST` at `0.0.0.0` only for Docker.

For a new installation, use a dedicated service user with access to the
private environment file. Preserve the existing unit on a running installation.
The template is in `deploy/yai-voice-npc.service`.

```ini
[Unit]
Description=Yai voice NPC
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/yai-voice-npc
EnvironmentFile=/opt/yai-voice-npc/.env
ExecStart=/usr/bin/node /opt/yai-voice-npc/dist/index.js
Restart=always
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo cp deploy/yai-voice-npc.service /etc/systemd/system/yai-voice-npc.service
sudo systemctl daemon-reload
sudo systemctl restart yai-voice-npc
sudo systemctl status yai-voice-npc
```

Check health on the loopback port and through nginx. Both must show
`"ok":true` and `"service":"yai"`.

```bash
curl -s http://127.0.0.1:28100/health
curl -s https://yai.sydear.space/health
```

Daily test, no Twilio minutes. From the repo, with the service already up,
this opens a text WebSocket to `127.0.0.1:28100` and signs it with
`TWILIO_AUTH_TOKEN` over `PUBLIC_WS_URL`, which is what the process checks.

```bash
cd /opt/yai-voice-npc
npm run simulate
```

To go through nginx instead:

```bash
YAI_URL=https://yai.sydear.space npm run simulate
```

Logs:

```bash
journalctl -u yai-voice-npc -f
```

### Call from a browser in Thailand

A Thai mobile calling the US Twilio number pays international rates. The
owner page at `https://yai.sydear.space/call` places the same Conversation
Relay call from Chrome. Twilio bills about $0.004 per minute for the Voice
SDK leg, plus the usual Conversation Relay rate, on the account balance.
nginx already proxies every path, including `/call`, to `127.0.0.1:28100`.
No nginx change.

1. Twilio Console → Account → API keys & tokens → Create API key. Choose
   Standard. Copy the SID (`SK…`) and the secret. The secret is shown once.
2. Twilio Console → Voice → Manage → TwiML apps → Create new TwiML App.
   Voice Configuration → Request URL:
   `https://yai.sydear.space/voice`, method POST. Save, and copy the App SID
   (`AP…`).
3. Add these to `/opt/yai-voice-npc/.env`. Pick a passcode only the owner
   knows. `TWILIO_ACCOUNT_SID` is the `AC…` value on the Console dashboard.

```bash
CALL_PAGE_PASSCODE=choose-a-long-passcode
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_API_KEY_SID=SKxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_API_KEY_SECRET=the-secret-from-step-1
TWILIO_TWIML_APP_SID=APxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

4. Restart and open the page on Android Chrome.

```bash
sudo systemctl restart yai-voice-npc
```

Then go to `https://yai.sydear.space/call`, select Thai (default), English
or Auto, type the passcode, and tap โทร. To change a fixed language, hang
up and select another before dialing again. The shared `WELCOME_GREETING`
is ignored. Optional `WELCOME_GREETING_TH` and `WELCOME_GREETING_EN` each
replace one greeting. Keep the AI disclosure in the matching language.
If any of those five variables is empty, `/call` stays 404 and the phone
number is unchanged. The page loads the Voice SDK from `/call/voice.js`
on this server. Twilio no longer hosts SDK 2 on a CDN. A wrong passcode
is refused, and five failures in ten minutes lock the caller.

The lock ignores `X-Real-IP` unless `TRUST_PROXY=true`. Turn that on only
after nginx overwrites the header with the real address:

```nginx
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr;
```

Then add `TRUST_PROXY=true` to `.env` and restart. Left false, a fake
header cannot open a new lockout bucket.

## 1. What has to be in `.env`

On a new installation only, create a private environment file. Keep it out of Git.

```bash
test -e .env || install -m 600 .env.example .env
```

Required:

- `NVIDIA_API_KEY` — key for the configured OpenAI-compatible endpoint
- `TWILIO_AUTH_TOKEN` — Twilio console, Account, API keys & tokens
- `ELEVENLABS_VOICE_ID` — 20-character ElevenLabs voice id for an older woman.
  See the note in `.env.example`. The server appends `-v4`.
- `PUBLIC_HTTP_URL` — `https://yai.sydear.space` (no path)
- `PUBLIC_WS_URL` — `wss://yai.sydear.space/ws` (this exact string is what
  Twilio signs)

`HOST` is `127.0.0.1` on NexNodo and `0.0.0.0` for Docker. `TWILIO_ACCOUNT_SID`
is optional for the phone webhook. The browser call page needs it, along
with the API key and TwiML App SID in the section above.

`NODE_ENV=production` refuses to boot if any of the required values are missing or if
signature checks are turned off. That is deliberate.

## 2. Alternative: Docker

NexNodo does not use Docker. This path is for another machine. From the
repo directory:

```bash
docker compose up -d --build
docker compose ps
curl -s http://127.0.0.1:8080/health
```

Compose publishes the port on `127.0.0.1` only. Twilio reaches it through the
tunnel or Caddy, not through an open port. `restart: unless-stopped` brings
it back after a reboot.

To change the model later (only before the deadline):

```bash
# edit NVIDIA_MODEL in .env, then:
docker compose up -d
```

Watch the latency lines:

```bash
docker compose logs -f yai
```

Inside the container the process keeps the default `HOST=0.0.0.0`. Compose
publishes that port on `127.0.0.1` only. A container that binds `127.0.0.1`
cannot be reached through the published port.

The systemd file to copy on NexNodo is `deploy/yai-voice-npc.service`.

## 3. Put TLS in front

NexNodo already has this: nginx, a Let's Encrypt certificate, and a
WebSocket upgrade for `yai.sydear.space`. Leave that config alone. The rest
of this section is for a different host.

Twilio needs a public `https://` webhook and a `wss://` socket with a real
certificate. Use one hostname and keep it until 16 February 2027. A temporary
`trycloudflare.com` URL changes and will break the number.

### Cloudflare Tunnel

Install `cloudflared`, create a named tunnel, and route the hostname at
`http://127.0.0.1:8080`. Named tunnels forward WebSocket upgrades.

```bash
cloudflared tunnel login
cloudflared tunnel create yai
cloudflared tunnel route dns yai yai.example.com
```

`~/.cloudflared/config.yml`:

```yaml
tunnel: <tunnel-uuid>
credentials-file: /home/you/.cloudflared/<tunnel-uuid>.json

ingress:
  - hostname: yai.example.com
    service: http://127.0.0.1:8080
  - service: http_status:404
```

```bash
sudo cloudflared service install
sudo systemctl enable --now cloudflared
```

Then:

```bash
PUBLIC_HTTP_URL=https://yai.example.com
PUBLIC_WS_URL=wss://yai.example.com/ws
```

### Caddy

Caddy gets a certificate and proxies WebSockets. See
`deploy/Caddyfile.example`.

```bash
caddy validate --config deploy/Caddyfile.example
# install that site, then:
sudo systemctl reload caddy
```

Use the same `PUBLIC_HTTP_URL` and `PUBLIC_WS_URL` as above. Open ports 80
and 443 to Caddy. Leave 8080 bound to localhost.

## 4. Point the Twilio number at Yai

1. Buy a **US local** number (or toll-free). Judges should not have to place
   an international call. Conversation Relay is about $0.07/min on the
   account; a US inbound leg is about $0.01/min more. A call to a Thai mobile
   is much more expensive, so don't test that way.
2. On the number: Voice configuration → "A call comes in" → Webhook,
   `POST https://yai.example.com/voice`.
3. Save. Call the number from a phone.
4. Leave auto-recharge **off**.

The webhook checks `X-Twilio-Signature` against `PUBLIC_HTTP_URL` plus the
path. The WebSocket upgrade checks the signature of `PUBLIC_WS_URL` exactly,
scheme included (`wss://`, not `https://`). If every call fails immediately,
the log line `rejected voice webhook: bad signature url=...` shows the URL
the server checked. Make that string match the webhook you configured.

While the voice id is still the placeholder, `/voice` says a short line and
hangs up without opening Conversation Relay.

## 5. Credit guard

Each caller gets one call at a time and 8 calls per rolling hour, by their
number. The process also caps concurrent calls (default 4) and hangs up
around 10 minutes. A silent caller gets one nudge, then a goodbye. All of
these are environment variables in `.env.example`. A refused call plays a
short line with `<Say>` and `<Hangup>`, so it does not start a Conversation
Relay minute.

Day-to-day testing should use `npm run simulate`, which never touches Twilio.
Spend real calls on the final check and on the judges.

## 6. Confirm it is actually up

```bash
curl -s https://yai.example.com/health
```

Confirm `ok` is true, `service` is `yai` and `model` matches the intended
deployment. Check `failedTurns` and `emptyTurns` after a short test call.
The [call rehearsal](README.md#rehearse-a-call) exercises language switching,
interruptions and memory. Compare `avgFirstTextSentMs` and `relayGap`
before changing models. A healthy HTTP response alone cannot verify
recognition, speech quality or credentials.
