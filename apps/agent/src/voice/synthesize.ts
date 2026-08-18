import { auraSpanishSpeakerSchema, synthesizeSpeechWithAura } from '@/voice/speech';
import { synthesizeSpeechThroughCache } from '@/voice/ttscache';

// The one production speech path: every caller gets the R2 cache, so a repeated
// utterance never costs a synthesis call twice.
export async function synthesizeCadmusSpeech(input: {
  readonly environment: Env;
  readonly text: string;
  readonly voiceId: string;
}): Promise<ArrayBuffer> {
  const speaker = auraSpanishSpeakerSchema.parse(input.voiceId);
  return synthesizeSpeechThroughCache({
    mediaBucket: input.environment.MEDIA,
    text: input.text,
    voiceId: input.voiceId,
    modelId: input.environment.WORKERS_AI_TTS_MODEL,
    synthesize: () =>
      synthesizeSpeechWithAura({
        text: input.text,
        speaker,
        aiBinding: input.environment.AI,
        modelId: input.environment.WORKERS_AI_TTS_MODEL,
      }),
  });
}
