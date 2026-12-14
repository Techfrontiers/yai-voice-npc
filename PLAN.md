# Yai — competition & build plan

## The competition

- **Event:** Twilio Voice AI Hackathon (Devpost) — https://twilio.devpost.com/
- **Track:** Track 2 — Voice-First NPC (a persona/character alive over a live
  phone call, built with Twilio + an AI backend)
- **Deadline:** 25 January 2027, 17:00 PT (26 January 2027, 08:00 Bangkok)
- **Judging:** 4 February 2027 – 16 February 2027, 17:00 PT.
  Winners announced 19 February 2027.
- **Stay live:** from the submission deadline until judging ends on
  16 February 2027, the phone number stays up, free for judges to call, and
  the running build stays unchanged from what was submitted.
- **Prizes (per track):** 1st $7,500 · 2nd $3,000 · Honorable Mention $1,500 × 6
  (total pool $30,000)
- **Format:** online, public, solo entry
- **Required tech:** Twilio Conversation Relay or Agent Connect, any LLM
- **Submission needs:**
  - Public GitHub repo with a license (this repo)
  - A text description in English (draft below — paste it into Devpost)
  - A public YouTube demo under 3 minutes, with a live call in the first
    10–15 seconds
  - A phone number judges can call

## Devpost text description (English)

Yai is a Thai AI grandmother you can call. She picks up with a warm
greeting, listens to your news and remembers the details until you hang up.

Tell her in Thai that you got a new job. Switch to English and ask what
you told her. She can tease you gently in either language. There is no
app or menu on the phone line.

A Twilio number connects through Conversation Relay. ElevenLabs v4 speaks,
Deepgram listens, and a WebSocket server streams replies from an
OpenAI-compatible language model. The voice follows the conversation
between Thai and English. Built for Track 2, Voice-First NPC.

## What we already have ready

- Twilio account created and upgraded with the hackathon promo credit
  (balance $25, auto-recharge OFF). The $25 is a permanent balance. It does
  not expire. Only the promo code had a redeem-by date (25 January 2027,
  17:00 PT). Conversation Relay is available on the account.
- Concept locked: **Yai**, a warm Thai grandmother. She speaks Thai with Thai
  callers and natural English with English callers.
- This repo, opened 12 December 2026. First running server is on the
  `cursor/yai-voice-npc-dc1a` branch.

## Decisions (12 December 2026)

- **Pipeline.** Twilio number → TwiML `<Connect><ConversationRelay>` →
  WebSocket (`wss`) to our server → LLM streams text tokens back.
  Conversation Relay does STT and TTS. We do not handle audio.
- **Voice.** ElevenLabs, via Conversation Relay's `ttsProvider`, using a v4
  voice id (`VOICE_ID-v4`). The id is `ELEVENLABS_VOICE_ID`. The placeholder
  stays until an older female voice is picked from the Twilio voice search
  (female, older; preview Thai and English). Same voice for `th-TH` and
  `en-US`, so she is one person. Docs:
  https://www.twilio.com/docs/voice/twiml/connect/conversationrelay and
  https://www.twilio.com/docs/voice/conversationrelay/voice-configuration
- **LLM.** NVIDIA's free OpenAI-compatible API
  (`https://integrate.api.nvidia.com/v1`, key `NVIDIA_API_KEY`). Default
  model `nvidia/nemotron-3.5-bolt-e4b`, measured on the owner's key: Thai
  first token about 742ms, English about 1s. `google/gemma-3-4b-it` and
  `google/gemma-3-12b-it` are listed by `/v1/models` but return 404 on this
  key. Responses are streamed. The model is `NVIDIA_MODEL`, so switching is
  a restart. Benchmark any candidate first (`NVIDIA_BENCH_PERSONA=1 npm run bench`).
- **Latency.** Each turn logs time-to-first-token, time to the first spoken
  token, total time, and the running average. Failed and empty turns are
  counted and shown on `/health`. If the average first spoken token is over
  2 seconds, or the model 404s or returns nothing, switch models. Fallbacks
  that produced text on this key, both over 2 seconds and each needing a
  fresh bench: `poolside/laguna-xs-2.1` (~2.2s), `thinkingmachines/inkling-2-small`
  (~6.9s). Not usable here: Gemma 3 4B and 12B (404), `inkling-2-mini`
  (reasoning only).
- **Language.** The browser starts in Thai and offers fixed English and
  automatic switching. Phone calls use automatic switching. A clear
  sentence or language request can switch the voice. Short acknowledgments,
  numbers and ambiguous names keep the current language.
- **Character.** She does not break character. Warm, gently teasing, 1–3
  sentences. The call keeps its own memory. An `interrupt` truncates history
  to `utteranceUntilInterrupt`.
- **Hosting.** NexNodo, the owner's Linux server, through at least
  mid-February 2027. Dockerfile, docker-compose, and a systemd unit.
  Health check, `.env.example`, `DEPLOY.md` (Cloudflare Tunnel or Caddy).
  Twilio signatures on the voice webhook and on the WebSocket upgrade.
  Per-caller and global rate limits, plus a call-length cap, so spam cannot
  drain the balance.

## Approach

1. **Persona first.** Yai's character sheet: warm, caring, a little nosy,
   food-obsessed ("have you eaten yet?"), gentle teasing, short natural
   sentences that sound good spoken aloud. No long monologues — phone calls
   are turn-by-turn.
2. **Call pipeline.** As decided above. A grandmother who answers after a
   long silence feels broken, so the 2 second line is a real switch, not a
   wish.
3. **Voice.** ElevenLabs v4 is chosen. The particular older female voice id
   is still the owner's pick.
4. **Memory.** Per-call conversation context so Yai remembers what you told
   her earlier in the call. Across-call memory is out of this version.
5. **Demo.** Record a real call: phone rings, Yai answers, a short warm
   conversation with one memorable moment. Live call in the first 10–15
   seconds of a public YouTube video, total under 3 minutes. The video is
   still to record.

## Who builds this round

This entry is built by **Panda** (our Grok agent, on the free month) with
sydear directing. Meena keeps the plan, the repo, and the deadline.

## Testing without burning credit (decided 2026-12-12)

- Twilio charges Conversation Relay $0.07/min on every call through its platform,
  internal SIP/client calls included. Outbound to a Thai mobile adds $0.10/min.
- Day-to-day testing: simulate an inbound call straight into our server
  (`npm run simulate`) — zero Twilio cost.
- Real Twilio calls only for final checks + judges. US inbound total ~$0.08/min.
- The $25 balance does not expire once redeemed (verified in console
  2026-12-12: $25.00 available, no expiry shown). Only the code itself had a
  redeem-by date (25 Jan 2027 17:00 PT). No own-money top-up needed for judging.

## Machine prepared (2026-12-13, Meena)
- Server: NexNodo box, code at /opt/yai-voice-npc (git clone of this repo),
  placeholder Node server in server/ on 127.0.0.1:28100, systemd unit
  yai-voice-npc (enabled, auto-restart). Node v24, Python 3.12 available.
- Public: https://yai.sydear.space (DNS-only A record, Let's Encrypt cert,
  nginx reverse proxy with websocket upgrade).
  - GET /health -> {"ok":true,...} (verified live)
  - POST /voice -> TwiML pointing ConversationRelay at wss://yai.sydear.space/ws
  - WS /ws -> placeholder reply; Panda replaces with real persona+LLM logic.
- Secrets: copy .env.example to .env on the box (NVIDIA_API_KEY,
  TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN). Never commit .env.
- Brain: NVIDIA free API, small fast model; benchmark first-call latency,
  swap model if average reply > 2s. (Decided 2026-12-12.)
- Language: Yai answers in the caller's language (Thai for sydear's testing,
  natural conversational English for judges).

## Progress update (2026-12-14)

- **Sub-1s live latency achieved (NexNodo `b537e1c`):**
  - Switched LLM from `gemini-3.8-flash` (`low`, ~1,752 ms bench median TTFT; 2,275 ms live `relayGap` p50) to **`gemini-3.5-flash-lite`** (`LLM_REASONING_EFFORT=minimal`, ~526 ms bench median TTFT), auto-omitting deprecated `temperature` on Gemini 3.5+ and pre-warming DNS/TCP/TLS on call `setup`.
  - Switched TTS to **`ELEVENLABS_VOICE_MODEL=v4_turbo`** (`playback` p50 dropped to 377 ms, max 541 ms) and removed the redundant Turn-1 `{ type: "language" }` frame.
  - Measured on live browser calls (`https://yai.sydear.space/health`, 13 turns, 0 failed, 0 empty, 3 interrupts, 2 language switches): **`relayGap` p50 = 958 ms, p95 = 1,498 ms** (`app` p50 559 ms, `playback` p50 377 ms, 7/11 samples under 1s; `modelFirstToken` p50 558 ms, 12/13 under 1s).
- **Track 2 Voice-First NPC upgrades:**
  - Added real-time Bangkok time-of-day world context (`src/world.ts`, 6 periods, exposed as `bangkokPeriod` on `/health`).
  - Sharpened Thai and English greetings and personas (`src/persona.ts`) to remove therapist clichés and keep lively 1–2 sentence spoken grandmother cadence.
  - Added a one-turn post-interrupt barge-in pivot cue (`src/session.ts`, `src/relay.ts`) and `/health` counters for `interrupts` and `languageSwitches`.
  - Expanded natural Thai↔English switch recognition (`src/language.ts`, including live-demo requests such as `"ยาย ลองพูดภาษาอังกฤษให้กรรมการฟังหน่อยสิ"`) and added `npm run simulate -- --demo` rehearsal mode.
- **Thai STT & turn-taking fixes (verified live):**
  - Confirmed Deepgram `nova-3` `language=multi` omits Thai (`th-TH`) and Deepgram `nova-2-general` had weak Thai accuracy. Switched default & NexNodo to **`RELAY_STT_MODE=follow`**, with **`STT_PROVIDER_TH=Google`** (`STT_MODEL_TH=auto`, omitting unsupported `telephony` model and unsupported `hints` for Google `th-TH/long` to avoid Twilio error `64101`), while keeping English on Deepgram `nova-3-general`.
  - Relaxed silence margins to `TURN_MIN_SILENCE_MS=500` and `SPEECH_TIMEOUT_MS=1000` to prevent mid-sentence Thai cutoffs.
  - Known behavior in `follow` mode: once switched to `en-US`, STT listens in English only, so returning to Thai requires saying `"Please speak Thai"` / `"Thai please"` in English.
- **Production & verification:**
  - Live on NexNodo via `/usr/local/libexec/yai-update` (`current=b537e1c`, 78/78 unit tests + GitHub Actions **Verify Yai** passing; `.env` backup saved at `/opt/yai-voice-npc/.env.bak-pre-sub2s`).

## Open items

- [x] Final ElevenLabs voice id configured and tested live (`v4_turbo`)
- [x] Switch the `yai-voice-npc` unit from the `server/` placeholder to verified releases (`deploy/RELEASE.md`)
- [x] Real browser calls verified under 2s (`relayGap` p50 958 ms, p95 1,498 ms, 0 failures) with Google Thai STT + Deepgram English STT
- [ ] Optional polish: review voice/persona preferences or add DTMF/UI language toggle if desired
- [ ] Buy and configure Twilio US phone number (`POST https://yai.sydear.space/voice`) for the demo and judges, and verify one real phone call
- [ ] Record public YouTube demo under 3 minutes (live call in the first 10–15 seconds; Thai call with English subtitles + live mid-call switch to English for judges + architecture/latency overview)
- [ ] Update and paste the English description (plus a short judge test guide) into Devpost
- [ ] Freeze the running build at the deadline (25 January 2027, 17:00 PT) and leave it live through 16 February 2027
