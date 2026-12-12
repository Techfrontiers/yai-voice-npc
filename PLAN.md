# Yai — competition & build plan

## The competition

- **Event:** Twilio Voice AI Hackathon (Devpost) — https://twilio.devpost.com/
- **Track:** Track 2 — Voice-First NPC (a persona/character alive over a live
  phone call, built with Twilio + an AI backend)
- **Deadline:** 26 January 2027, 08:00 Bangkok time
- **Prizes (per track):** 1st $7,500 · 2nd $3,000 · Honorable Mention $1,500 × 6
  (total pool $30,000)
- **Format:** online, public, solo entry
- **Required tech:** Twilio Conversation Relay or Agent Connect, any LLM
- **Submission needs:**
  - Public GitHub repo with a license (this repo)
  - Demo video under 3 minutes, with a live call in the first 10–15 seconds
  - A phone number judges can call

## What we already have ready

- Twilio account created and upgraded with the hackathon promo credit
  (balance $25, auto-recharge OFF, promo expires 25 Jan 2027 17:00 PT).
  Conversation Relay is available on the account.
- Concept locked: **Yai**, a warm Thai grandmother voice NPC, speaking
  English, Track 2.
- This repo, opened 12 December 2026.

## Approach

1. **Persona first.** Yai's character sheet: warm, caring, a little nosy,
   food-obsessed ("have you eaten yet?"), gentle teasing, short natural
   sentences that sound good spoken aloud. No long monologues — phone calls
   are turn-by-turn.
2. **Call pipeline.** Twilio number → Conversation Relay WebSocket →
   our server → LLM (persona + conversation memory) → TTS voice → back to
   the caller. Keep latency low; a grandmother who answers after 5 seconds
   of silence feels broken.
3. **Voice choice (open decision).** Pick the TTS voice that sounds most
   like a Thai grandmother speaking English. ElevenLabs is the current
   recommendation; final pick still pending.
4. **Memory.** Keep per-caller conversation context so Yai remembers what
   you told her earlier in the call (and, if time allows, across calls).
5. **Demo.** Record a real call: phone rings, Yai answers, a short warm
   conversation with one memorable moment. Live call in the first 10–15
   seconds of the video, total under 3 minutes.

## Who builds this round

This entry is built by **Panda** (our Grok agent, on the free month) with
sydear directing. Meena keeps the plan, the repo, and the deadline.

## Open items

- [ ] Final TTS voice pick
- [ ] Twilio phone number for the demo/judges
- [ ] Server host for the Conversation Relay WebSocket endpoint
- [ ] Demo video
## Testing without burning credit (decided 2026-12-12)
- Twilio charges Conversation Relay $0.07/min on every call through its platform,
  internal SIP/client calls included. Outbound to a Thai mobile adds $0.10/min.
- Day-to-day testing: simulate an inbound call straight into our server
  (mock Conversation Relay websocket client) — zero Twilio cost.
- Real Twilio calls only for final checks + judges. US inbound total ~$0.08/min.
- The $25 promo credit does not expire once redeemed (verified in console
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
  English with Thai-grandma accent + occasional Thai words for judges).
