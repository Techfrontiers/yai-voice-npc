# Deploy Yai on NexNodo

Yai has to answer the phone from the submission deadline (**25 January 2027,
17:00 PT**) until judging ends (**16 February 2027, 17:00 PT**). After you
submit, leave this build running and do not deploy behavior changes. Judges
call a US number; your Twilio balance pays for the call, so the caller is not
billed by us. Keep auto-recharge off.

The $25 Twilio balance is a permanent balance. It does not expire. The promo
code itself had a redeem-by date; the redeemed credit does not.

## 1. What has to be in `.env`

Copy the example and fill it in on the server. Do not commit `.env`.

```bash
cp .env.example .env
```

Required:

- `NVIDIA_API_KEY` — free key from https://build.nvidia.com/
- `TWILIO_AUTH_TOKEN` — Twilio console, Account, API keys & tokens
- `ELEVENLABS_VOICE_ID` — 20-character ElevenLabs voice id for an older woman.
  See the note in `.env.example`. The server appends `-v4`.
- `PUBLIC_HTTP_URL` — `https://yai.example.com` (your real host, no path)
- `PUBLIC_WS_URL` — `wss://yai.example.com/ws` (this exact string is what
  Twilio signs)

`NODE_ENV=production` refuses to boot if any of those are missing or if
signature checks are turned off. That is deliberate.

## 2. Run it

Docker is the path to leave it up. From the repo directory:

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

### Without Docker

On the server, with Node 22:

```bash
npm ci
npm run build
sudo useradd --system --home /opt/yai --shell /usr/sbin/nologin yai || true
sudo mkdir -p /opt/yai
sudo cp -r dist package.json package-lock.json node_modules /opt/yai/
sudo cp .env /opt/yai/.env
sudo cp deploy/yai.service /etc/systemd/system/yai.service
sudo systemctl daemon-reload
sudo systemctl enable --now yai
sudo systemctl status yai
```

The unit restarts the process if it exits. `Environment=NODE_ENV=production`
is set in the unit file.

## 3. Put TLS in front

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

You want `"ok": true` and `"model": "nvidia/nemotron-3.5-bolt-e4b"`. `failedTurns` and `emptyTurns` should stay at 0. Then
place one short call. In the logs you should see `incoming call`, `setup`,
a `language` line, and a `turn` line with `firstSpoken` and `avgFirstSpoken`.

If `avgFirstSpoken` stays over 2000, change `NVIDIA_MODEL` to a fallback from
the README and recreate the container. Run `npm run bench` on NexNodo first
so you are measuring the path the phone will use.
