# Yai — a Thai grandmother you can call

**Yai** (ยาย) is a voice-first NPC: a warm Thai grandmother who lives on a
phone number. You call her, she picks up, and you just talk — about your day,
your food, your worries. She remembers the conversation, teases you gently,
and always asks if you have eaten yet.

She answers in the caller's language. Thai callers get natural spoken Thai.
English callers get English with a Thai-grandma flavour and the occasional
"look-oei" (ลูกเอ๋ย).

Built for the **Twilio Voice AI Hackathon**, Track 2: Voice-First NPC.
Submission deadline: **25 January 2027, 17:00 PT** (26 January 2027, 08:00
Bangkok). The number has to stay up, free to call, through judging on
**16 February 2027**.

## How it works

A Twilio number answers with TwiML that connects
[Conversation Relay](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay).
Conversation Relay does speech-to-text and text-to-speech. Our server only
sees text:

1. Twilio opens a WebSocket to `wss://<your-host>/ws`.
2. The caller speaks. Conversation Relay sends a `prompt`.
3. The server streams a short reply from a small NVIDIA model and sends
   `text` tokens back as they arrive. Conversation Relay speaks them with
   ElevenLabs v4.
4. If the caller barges in, an `interrupt` message truncates what Yai
   "remembers" to the words that were actually played.
5. If the caller switches language, the server sends a `language` message so
   both TTS and STT follow.

The default model is `nvidia/nemotron-3.5-bolt-e4b`. On the owner's free
NVIDIA key, with the full persona, Thai time-to-first-token averaged 742ms
and English about a second. `google/gemma-3-4b-it` and `google/gemma-3-12b-it`
show up in `/v1/models` but return 404 for this key. Larger catalog models
are not used.

## What you need to provide

The repo does not contain secrets. Before a real phone call works, set these
in `.env` (see `.env.example`):

| Variable | Where it comes from |
| --- | --- |
| `NVIDIA_API_KEY` | A free key from [build.nvidia.com](https://build.nvidia.com/) |
| `ELEVENLABS_VOICE_ID` | An older female voice id from the [Twilio voice picker](https://www.twilio.com/docs/voice/conversationrelay/voice-configuration). The server appends `-v4`. |
| `TWILIO_AUTH_TOKEN` | Twilio console → Account → API keys & tokens |
| `PUBLIC_HTTP_URL` | The public `https://` origin Twilio will call, with no path |
| `PUBLIC_WS_URL` | The matching `wss://` URL, exactly `wss://<host>/ws` |
| A Twilio phone number | A US local number is the right choice for judges. Point its voice webhook at `POST https://<host>/voice`. |

Hosting steps, TLS, and the webhook screen are in [DEPLOY.md](DEPLOY.md).

## Run it locally

Node.js 22 or newer.

```bash
npm install
cp .env.example .env
# put NVIDIA_API_KEY in .env for a live model; leave the Twilio token empty
npm run dev
```

`npm run dev`, `npm run simulate`, and `npm run bench` read `.env` from the
current directory. A variable already set in the environment is left as it is.

In another terminal:

```bash
npm test          # WebSocket, language switching, interrupt, mocked NVIDIA stream
npm run simulate  # Thai then English text call. Skips if NVIDIA_API_KEY is unset
npm run bench     # time-to-first-token for the default model and the fallbacks
```

`npm run dev` listens on port 8080.

- `GET /health` — liveness
- `POST /voice` — Twilio voice webhook (TwiML)
- `GET /` — a one-line check that the process is up
- WebSocket `/ws` — Conversation Relay

With no `TWILIO_AUTH_TOKEN`, signature checks are off so the simulator can
connect. The process says so at startup. Do not expose that process on the
internet. A phone call is also refused until `ELEVENLABS_VOICE_ID` is a real
20-character id, so a placeholder cannot open a billed Conversation Relay
session.

`npm run simulate` talks to a server that is already running, or starts one
for the conversation and stops it afterwards. It sends a Thai line and then
an English line and prints Yai's replies. It exits 0 without calling NVIDIA
when the key is missing.

## Tests

```bash
npm test
npm run typecheck
```

The tests cover setup, final and partial prompts, interrupt truncation,
reconnect memory, Thai/English language messages, Twilio signature checks,
the rate guard, and NVIDIA SSE streaming with a fake HTTP response. Nothing
in `npm test` calls NVIDIA or Twilio.

## Latency and switching models

Every completed turn logs time-to-first-token from the model, time to the
first text token sent toward TTS, the total time, and the running average:

```text
[yai] turn lang=th model=nvidia/nemotron-3.5-bolt-e4b llmTtft=742ms firstSpoken=780ms total=1400ms avgFirstSpoken=742ms n=3 failed=0 empty=0
```

`GET /health` reports `turns`, `failedTurns`, `emptyTurns`, and
`avgFirstSpokenMs`. A 404, a reasoning-only stream, or an empty reply is
logged as `ERROR` and counted. The average resets when the process restarts.

If the average time to the first spoken token goes over **2 seconds**, or the
model starts failing, the log names the fallbacks. Switching is one
environment variable, then a restart. Benchmark that model on this key
before you leave it on. An empty bench reply is a failure, not a time.

```bash
npm run bench
NVIDIA_BENCH_PERSONA=1 npm run bench
NVIDIA_BENCH_MODELS=poolside/laguna-xs-2.1 npm run bench
```

The script skips with exit 0 when `NVIDIA_API_KEY` is unset. It measures two
short runs of an English prompt and a Thai prompt. `NVIDIA_BENCH_PERSONA=1`
sends Yai's real system prompt plus a short history, with `max_tokens` 100,
so the numbers are closer to a phone turn.

Fallbacks that produced speech on the owner's key. Both were slower than 2
seconds. Measure them again before switching:

| Model | What the owner's bench saw |
| --- | --- |
| `poolside/laguna-xs-2.1` | Real reply, about 2.2s to the first token. |
| `thinkingmachines/inkling-2-small` | Real reply, about 6.9s to the first token. |

Not usable on that free key: `google/gemma-3-4b-it` and `google/gemma-3-12b-it` (404 even though `/v1/models` lists them), `thinkingmachines/inkling-2-mini` (reasoning only, no reply text). Also tried and worse: `minimax-m3.1-flash`, `nemotron-3.5-lightning-30b-a3b`, and `step-5-preview` (reasoning only), `glm-5.3-flash` (timeout), `riva-translate-4b-instruct-v2` (translated instead of answering).

## Deploy

The phone number has to stay up from the deadline through 16 February 2027.
[DEPLOY.md](DEPLOY.md) covers Docker, a systemd unit, Cloudflare Tunnel or
Caddy, the Twilio webhook, signature checks, and the per-caller rate guard.

## Character

Yai does not break character. Replies are one to three short sentences, warm
and a little nosy, and she remembers what was said earlier in the call. The
prompt is in `src/persona.ts`.

## License

MIT — see [LICENSE](LICENSE).
