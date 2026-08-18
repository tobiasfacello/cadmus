import { z } from 'zod';

import { CADMUS_TTS_VOICE } from '@/configuration/identity';

// The desk device plays TTS straight out of I2S, so the server asks Aura-2
// for raw PCM instead of mp3: no decoder has to run on the ESP32. linear16
// with no container is headerless s16le mono, exactly what the firmware
// expects, at the sample rate below.
export const TTS_PCM_SAMPLE_RATE_HZ = 24000;
export const TTS_PCM_CHANNEL_COUNT = 1;

// The ten speakers `@cf/deepgram/aura-2-es` documents for its `speaker`
// input, verified against the model's catalog entry.
export const AURA_SPANISH_SPEAKER_LIST = [
  'sirio',
  'nestor',
  'carina',
  'celeste',
  'alvaro',
  'diana',
  'aquila',
  'selena',
  'estrella',
  'javier',
] as const;

export type AuraSpanishSpeaker = (typeof AURA_SPANISH_SPEAKER_LIST)[number];

export const auraSpanishSpeakerSchema = z.enum(AURA_SPANISH_SPEAKER_LIST);

// Override per deployment with the optional CADMUS_TTS_VOICE_OVERRIDE var
// (kept out of wrangler.jsonc's `vars` so switching speakers never trips the
// literal-type lockstep with testing.ts). An invalid override throws
// immediately instead of reaching Cloudflare and failing mid-conversation.
export function resolveCadmusTtsSpeaker(environment: Env): AuraSpanishSpeaker {
  const configuredOverride = environment.CADMUS_TTS_VOICE_OVERRIDE;
  if (configuredOverride === undefined || configuredOverride.trim().length === 0) {
    return CADMUS_TTS_VOICE;
  }
  const parsedSpeaker = auraSpanishSpeakerSchema.safeParse(configuredOverride);
  if (!parsedSpeaker.success) {
    throw new Error(
      `CADMUS_TTS_VOICE_OVERRIDE inválido: "${configuredOverride}". ` +
        `Usá uno de estos speakers de Aura-2 ES: ${auraSpanishSpeakerSchema.options.join(', ')}.`,
    );
  }
  return parsedSpeaker.data;
}

// See src/voice/stt.ts for why this narrow, non-overloaded restatement of
// `Ai.run`'s fallback signature exists instead of using `Ai` directly. This
// one keeps the `options` parameter since the raw-response request below
// needs it.
type WorkersAiRunner = {
  readonly run: (
    modelId: string,
    inputs: Record<string, unknown>,
    options?: AiOptions,
  ) => Promise<Record<string, unknown> | Response>;
};

export async function synthesizeSpeechWithAura(input: {
  readonly text: string;
  readonly speaker: AuraSpanishSpeaker;
  readonly aiBinding: WorkersAiRunner;
  readonly modelId: string;
}): Promise<ArrayBuffer> {
  let rawResult: unknown;
  try {
    // returnRawResponse sidesteps Workers AI's ambient output type for this
    // model, which claims a plain `string` ("in MP3 format") regardless of
    // the requested encoding — the raw Response body is the one thing
    // guaranteed to carry the actual linear16 bytes untouched. The modelId
    // here is a runtime string rather than a literal, so it always resolves
    // to the binding's untyped fallback overload (`Promise<Record<string,
    // unknown>>`) even with `returnRawResponse: true` requested — the actual
    // runtime value is still a `Response`, checked below instead of cast.
    rawResult = await input.aiBinding.run(
      input.modelId,
      {
        text: input.text,
        speaker: input.speaker,
        encoding: 'linear16',
        sample_rate: TTS_PCM_SAMPLE_RATE_HZ,
        container: 'none',
      },
      { returnRawResponse: true },
    );
  } catch (error) {
    const failureDetail = error instanceof Error ? error.message : String(error);
    throw new Error(`TTS falló: ${failureDetail}`, { cause: error });
  }

  if (!(rawResult instanceof Response)) {
    throw new Error('TTS: Workers AI no devolvió una respuesta raw');
  }
  if (!rawResult.ok) {
    throw new Error(`TTS falló con status ${rawResult.status}`);
  }

  return rawResult.arrayBuffer();
}
