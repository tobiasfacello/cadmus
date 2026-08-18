# Voice

Cadmus is voice-first. Replies are written to be spoken: short, natural sentences rather than long markdown essays. Anything headed for TTS also passes through `sanitizeTextForSpeech` (`apps/agent/src/voice/sanitize.ts`) so stray markdown never gets read out loud ("asterisco asterisco…").

## Pipeline

1. **STT** — device audio is transcribed by Workers AI Whisper Large V3 Turbo (`@cf/openai/whisper-large-v3-turbo` by default)
2. **Reasoning** — the model sees soul + mode prompts, session context, and tool results
3. **TTS** — the reply is synthesized by Workers AI's Aura-2 ES and streamed to the device as raw 24 kHz s16le mono PCM (`encoding: linear16`, `container: none`, no decoder on the ESP32)

Long replies are spoken in sentence-sized segments (`apps/agent/src/voice/segment.ts`, ≤280 chars each): the turn only waits for the first segment, and each following segment is synthesized while the previous one plays. The paced stream (`apps/agent/src/voice/stream.ts`) additionally caps the device backlog at 4 s — the firmware queues ~6.8 s of frames and silently drops overflow, which used to clip the tail of replies longer than ~30 s.

One more cost layer sits on that path:

- **TTS cache** — every production synthesis goes through `apps/agent/src/voice/synthesize.ts`, which wraps Aura-2 in the cache from `apps/agent/src/voice/ttscache.ts`: R2 objects under `tts-cache/` keyed by SHA-256 of voice+model+text. Repeated utterances (acks, daily reminders) cost zero Workers AI calls. Cache failures degrade to direct synthesis; entries never expire (change voice/model → new keys, old ones become garbage that can be bulk-deleted by prefix).

`onTextDelta` (`apps/agent/src/voice/llm.ts`) still exists as the hook `apps/agent/src/turn/run.ts` uses to close the first speech segment and start synthesizing it early, but it no longer fires mid-generation: Workers AI's streaming wire format for `chatWithWorkersAi`'s llama call isn't verified, so the LLM call runs non-streaming and the callback fires once with the complete text. The "speak the first sentence while the model is still writing the rest" latency win from the OpenRouter/ElevenLabs pipeline is gone for now — first audio waits for the full reply.

Configuration knobs:

- `AI` — the Workers AI binding (`apps/agent/wrangler.jsonc`), no separate key
- `WORKERS_AI_TTS_MODEL` — `apps/agent/wrangler.jsonc` var, default `@cf/deepgram/aura-2-es`
- `CADMUS_TTS_VOICE` — default speaker constant in `apps/agent/src/configuration/identity.ts` (the owner seam), one of Aura-2 ES's ten Spanish speakers (`sirio`, `nestor`, `carina`, `celeste`, `alvaro`, `diana`, `aquila`, `selena`, `estrella`, `javier`); override per deployment with the optional `CADMUS_TTS_VOICE_OVERRIDE` env var
- STT/LLM also run on Workers AI: `WORKERS_AI_STT_MODEL`, `WORKERS_AI_MODEL`

Implementation details sit under `apps/agent/src/voice/`.

## Interruption

Speech is cancellable mid-reply. The device sends `abort`; the agent sets a flag that the
paced loop checks between chunks (`shouldStop` in `apps/agent/src/voice/stream.ts`), so sending stops
within one chunk instead of at the end of the clip. The server then sends `tts_aborted`,
because `tts_start` promised a byte count the device is counting against — without it the
device waits forever for audio that was cancelled.

Two consequences worth knowing: an abort ends the *whole* reply, not just the current
segment (remaining segments are never synthesized, which also saves the credits), and a
new turn always clears the flag, so an abort can never leak into the next reply.

## Captions

The server can attach a caption to `ui_state` so the ESP32 can show what is being said even when audio is hard to hear.

## Latency mindset

The loop favors quick spoken answers. Deep research and heavy sandbox jobs should leave the interactive path and return later instead of blocking the desk in `thinking` indefinitely.

## Navigation

Prev: [Protocol](protocol.md) · Next: [Persona](persona.md)
