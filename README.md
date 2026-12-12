# Yai — a Thai grandmother you can call

**Yai** is a voice-first NPC: a warm Thai grandmother who lives on a phone
number. You call her, she picks up, and you just talk — about your day, your
food, your worries. She remembers the conversation, teases you gently, and
always asks if you have eaten yet.

Built for the **Twilio Voice AI Hackathon** (Track 2: Voice-First NPC).

## How it works

- **Twilio Conversation Relay** carries the live phone call: speech-to-text
  in, text-to-speech out, over a WebSocket to our server.
- An **LLM backend** plays Yai: persona, memory of the conversation, and the
  warm, slightly nosy grandmother character.
- A **TTS voice** gives her a voice that sounds like her — soft, unhurried,
  unmistakably a Thai grandmother speaking English with love.

## Status

Planning / early build. Competition deadline: **26 January 2027**.

See [PLAN.md](PLAN.md) for the competition details and build plan.

## License

MIT — see [LICENSE](LICENSE).
