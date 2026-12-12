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

The default model is `google/gemma-3-4b-it`. It is on the free NVIDIA API,
small enough to aim for a first spoken token under two seconds, and trained
for 140+ languages including Thai. The 1B Gemma is English-only, so 4B is the
smallest Gemma that can take a Thai test call. Larger catalog models are
intentionally not used.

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
[yai] turn lang=th model=google/gemma-3-4b-it llmTtft=380ms firstSpoken=410ms total=1100ms avgFirstSpoken=410ms n=3
```

The average resets when the process restarts. If the average time to the
first spoken token goes over **2 seconds**, the log names the fallbacks and
tells you to change `NVIDIA_MODEL` and restart. That is the whole switch:
one environment variable, then `docker compose up -d` or a service restart.

Benchmark the candidates from this machine (or from NexNodo, which is what
matters):

```bash
npm run bench
NVIDIA_BENCH_MODELS=google/gemma-3-4b-it npm run bench
```

The script skips with exit 0 when `NVIDIA_API_KEY` is unset. It measures two
short runs of an English prompt and a Thai prompt. `max_tokens` is 40 in the
benchmark so the total time is not a long essay.

Fallbacks, all smaller than the giant models on the catalog:

| Model | When to try it |
| --- | --- |
| `nvidia/nemotron-3.5-bolt-e4b` | Fastest small model in public probes (about 120ms to the first token). English-first. Listen to a Thai call before leaving it on for judging. |
| `thinkingmachines/inkling-2-mini` | Smallest-named general model currently listed. Benchmark it; drop it if the catalog returns 404. |
| `google/gemma-3-12b-it` | Same family as the default, stronger multilingual scores. Use it only if 4B sounds thin and the benchmark is still under 2 seconds. |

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
