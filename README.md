# Yai · ยาย

**Everyone deserves a grandmother to call.**

Yai is a fictional Thai AI grandmother for people who miss the easy comfort of calling home. Try telling her you got a new job. Switch to Thai halfway through, interrupt her with a correction, then ask what you told her. The conversation belongs to this call. A fresh call starts with a clean slate.

Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/), Track 2, Voice-First NPC.

## One phone call

1. A phone or the passcode-protected browser page connects through Twilio Voice. Twilio posts a signed webhook to `/voice`.
2. The app returns TwiML for [Conversation Relay](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay). Relay opens a signed WebSocket to `/ws` and sends Deepgram transcripts.
3. Yai replies in the caller's language. Phone calls use multilingual recognition by default. The app streams text from an OpenAI-compatible chat endpoint to ElevenLabs through Relay.
4. An interruption cancels the stream and trims the conversation to what Relay reports was heard. A stalled model gets a short recovery line. A brief reconnect can resume the same session.

The server handles text and keeps session history in memory. A dropped relay can reconnect for 15 seconds. With the default one-call limit, a new call from the same identified caller can take over a disconnected reservation immediately. It starts fresh and counts against the hourly limit. Interrupt logs contain the length of the played text. They omit its contents. Service providers process call data under their own policies. Use fictional details during testing.

## Choosing a language

The owner page defaults to Thai for the entire call. Select English to stay in English or Auto to switch during the conversation. Fixed modes select the matching recognizer, voice, greeting and replies. They keep that choice on a reconnect.

Phone calls use Auto. The browser and +66 calls open in Thai. Other numbers open in English. After the greeting, a clear sentence or a request like “Thai please” or “พูดอังกฤษหน่อย” can switch the voice. Ambiguous fragments such as “OK” or digits keep the current language. Automatic detection is a heuristic and depends on transcription.

Each prompt asks for names in the selected script. The speech filter removes unexpected Thai or Latin text before playback and memory. If a whole reply is filtered out, Yai asks the caller to repeat. A model that ignores the spelling instruction can still lose a name. Test names, brand mentions and intentional switches with real audio before recording a demo.

## Saying goodbye

A clear standalone final transcript such as “แค่นี้นะยาย”, “หนูจะวางสายแล้วนะ” or “I have to go now” starts the closing turn. A question, a negated request, quoted speech or a partial transcript should leave the line open. The phrase matcher is conservative. Unrecognized farewells can still get a conversational reply without automatic hangup.

The closing prompt asks for one real event, one useful next step if appropriate and a warm sign-off in at most two short sentences. It uses up to 120 in-call messages in one streaming request. A first-turn goodbye or a failed request before any text gets a short local goodbye. An unattended call gets a neutral farewell after the silence warning. The maximum call duration remains a hard stop.

Yai waits four seconds after Relay reports that playback stopped. New speech cancels the countdown before a transcript arrives. A brief sign-off like “ขอบคุณนะยาย” restarts the four-second wait without another summary. A new topic resumes the call. Missing playback events have a 20-second fallback. After Relay ends, TwiML hangs up. Hanging up manually stops playback immediately.

## Run and verify locally

Use Node 22 or 24 and npm. The following checks run offline after dependency installation and require no service credentials.

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
node scripts/smoke.mjs
```

The smoke test starts the compiled server on loopback, fetches the browser SDK from the app and checks a signed webhook with dummy credentials. GitHub Actions repeats the checks on both Node versions and runs the smoke test after removing development dependencies.

## Configure a call

Copy `.env.example` to a new `.env` for local development. Keep an existing deployment's private configuration intact. Bind to `HOST=127.0.0.1` for local work. Run `npm run dev` or start the compiled app with `npm start`. Never expose an unsigned simulator to the internet.

| Setting | Purpose |
| --- | --- |
| `NVIDIA_BASE_URL` | OpenAI-compatible API root with no trailing `/chat/completions` |
| `NVIDIA_API_KEY` | Credential for the chosen endpoint |
| `NVIDIA_MODEL` | Model ID supported by that provider |
| `LLM_REASONING_EFFORT` | Optional reasoning level (`none`, `minimal`, `low`, `medium`, `high`, `default`). Auto-selects the lowest supported level on Gemini when unset |
| `TWILIO_AUTH_TOKEN` | Verify webhook and WebSocket signatures |
| `ELEVENLABS_VOICE_ID` | The selected voice ID from the [voice picker](https://www.twilio.com/docs/voice/conversationrelay/voice-configuration) |
| `ELEVENLABS_VOICE_MODEL` | ElevenLabs model suffix when `ELEVENLABS_VOICE_ID` has none (`v4`, `v4_turbo`, `flash_v2_5`; default `v4`) |
| `PUBLIC_HTTP_URL` | Public HTTPS origin without a path |
| `PUBLIC_WS_URL` | Exact public WebSocket URL ending in `/ws` |

The hosted setup uses Gemini through the OpenAI-compatible endpoint. The variable names reflect the original NVIDIA prototype. Keep the key, URL and model together for the same provider. The example defaults to Nemotron. Confirm the selected model at `GET /health`. Model availability and API charges depend on the configured provider.

See [deployment instructions](DEPLOY.md) for HTTPS, systemd, the optional browser client and the Twilio phone number. Point the number's incoming voice webhook to `POST https://<host>/voice`. Review the greeting and any required notices before accepting public calls.

## Rehearse a call

With the model configured, `npm run simulate` exercises Thai and English text over a local WebSocket. It uses the model API and skips Twilio. Without a key it exits early. The benchmark defaults to the configured model only. To compare model IDs and reasoning levels on the same compatible endpoint, run `NVIDIA_BENCH_PERSONA=1 NVIDIA_BENCH_MODELS="gemini-3.8-flash@low,gemini-3.6-flash@minimal,gemini-3.5-flash-lite@minimal" npm run bench`. Both commands may incur model charges.

For a six-turn conversation about selling handmade bags, run `npm run simulate -- --care` with a configured local model endpoint. This also uses the model API. Review the replies together. Yai should show interest in the first sale, ask a short question tied to the story, and build on the answer without grilling the caller. She should answer the request for advice directly, acknowledge the worry about time, and leave questions out when the caller asks her to listen. The sign-off should briefly recall the bag order and respect the request to listen. The script checks for missing replies and fallbacks. A human judges the conversation.

For real audio tests, select Auto on the owner’s browser page and repeat the test from a telephone.

| Caller action | Listen for |
| --- | --- |
| “I'm Mali. I got the job!” | A specific, warm response to the news |
| Interrupt with “Actually, the interview is tomorrow.” | The old voice stops and Yai acknowledges the correction |
| “ยาย จำได้ไหมว่าพรุ่งนี้หนูจะไปไหน” (Where am I going tomorrow?) | Yai replies in Thai about the interview |
| “What name did I give you?” | She recalls Mali in English |
| Say “แค่นี้นะยาย” and then “เดี๋ยวก่อน” during the pause | A short recap about the corrected interview date, then the line stays open |
| Say “I have to go now” and wait | A warm English recap and a four-second pause after speech before hangup |
| Redial and ask for the name again | A new session does not know it |

## Measure turn taking

[Twilio Turn Detection](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay) uses a default minimum silence of 500 ms (`TURN_MIN_SILENCE_MS`) with a 1000 ms default timeout (`SPEECH_TIMEOUT_MS`) if uncertain. Check for clipped Thai and English phrases. Set `RELAY_TURN_DETECTION=false` to restore the prior timing or `SPEECH_TIMEOUT_MS=provider` to leave timing to the STT provider. A new final transcript cancels an unfinished model request before its first spoken text. Simple audio checks like “ยายได้ยินหนูไหม” get a local response. No speculative model calls are made for partial transcripts.

`SPEECH_TIMEOUT_MS` defaults to 1000 and `TURN_MIN_SILENCE_MS` defaults to 500. Set `SPEECH_TIMEOUT_MS=provider` to omit the attribute. `STT_PROVIDER_TH` defaults to `Deepgram` (`STT_MODEL_TH=nova-2-general`) for verified Thai recognition; setting `STT_PROVIDER_TH=Google` omits `speechModel` unless explicitly configured (Twilio rejects `google/th-TH/telephony`). `RELAY_STT_MODE` defaults to `follow` (starting browser/+66 calls on `th-TH` and US calls on `en-US`, switching STT and TTS together, because Deepgram `multi` omits Thai); set `RELAY_STT_MODE=multi` only for languages in Deepgram's multilingual pool. `MODEL_IDLE_TIMEOUT_MS` defaults to 4500 and resets when the model streams speakable text. Restart after changing settings.

- `/health` reports `avgFirstTextSentMs` for the app's first outgoing text. The legacy `avgFirstSpokenMs` field is an alias.
- `activeCalls` includes every reserved slot. `callStates` separates connected calls, pending setups and disconnected calls awaiting reconnect.
- `speakerEvents` counts recognized caller and agent start/stop events. `unparsed` counts unknown values for recognized speaker events, and `other` counts other info/debug frames. A zero count can help diagnose missing gap samples. No raw event contents are exposed.
- `relayGap` shows p50 and p95 for up to 100 recent complete pairs of caller-stop and agent-start events measured at the server. Percentiles are null until a sample arrives. Check the event format on a real call if the sample count remains zero.
- `relayGap.prompt`, `relayGap.app` and `relayGap.playback` summarize the three segments. Each distribution includes a maximum and counts below one second and at least five seconds. `modelFirstToken` tracks the last 100 successful model starts separately from direct replies. Unpaired speaker events, interrupted turns and timeouts can leave gaps in the measurements. Compare like-for-like conversations.
- The `[yai] relay` log splits each gap into time before the prompt, app time to first text and time until the playback event. Network delays influence these estimates. Only listening at the handset captures the full experience.

Compare the same sentences, recording false cutoffs, interruptions, empty turns and failures alongside latency. Keep the same model, voice and network when comparing timeout settings.

## License

[MIT](LICENSE)
