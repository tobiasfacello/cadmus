import { describe, expect, it } from 'bun:test';

import {
  AURA_SPANISH_SPEAKER_LIST,
  auraSpanishSpeakerSchema,
  synthesizeSpeechWithAura,
} from '@/voice/speech';

type CapturedRunCall = {
  readonly modelId: string;
  readonly inputs: Record<string, unknown>;
  readonly options: AiOptions | undefined;
};

function buildArrayBuffer(byteList: readonly number[]): ArrayBuffer {
  const arrayBuffer = new ArrayBuffer(byteList.length);
  new Uint8Array(arrayBuffer).set(byteList);
  return arrayBuffer;
}

function createCapturingAiBinding(rawAudioResponse: Response) {
  const callList: CapturedRunCall[] = [];
  const aiBinding = {
    async run(modelId: string, inputs: Record<string, unknown>, options?: AiOptions) {
      callList.push({ modelId, inputs, options });
      return rawAudioResponse;
    },
  };
  return { aiBinding, callList };
}

describe('synthesizeSpeechWithAura', () => {
  it('requests linear16/24kHz/no-container raw PCM and returns the raw bytes', async () => {
    const { aiBinding, callList } = createCapturingAiBinding(
      new Response(buildArrayBuffer([1, 2, 3]), { status: 200 }),
    );

    const audioBuffer = await synthesizeSpeechWithAura({
      text: 'hola mundo',
      speaker: 'carina',
      aiBinding,
      modelId: '@cf/deepgram/aura-2-es',
    });

    expect(new Uint8Array(audioBuffer)).toEqual(new Uint8Array([1, 2, 3]));
    expect(callList).toHaveLength(1);
    expect(callList[0].modelId).toBe('@cf/deepgram/aura-2-es');
    expect(callList[0].inputs).toMatchObject({
      text: 'hola mundo',
      speaker: 'carina',
      encoding: 'linear16',
      sample_rate: 24000,
      container: 'none',
    });
    expect(callList[0].options).toMatchObject({ returnRawResponse: true });
  });

  it('throws on a non-ok raw response', async () => {
    const { aiBinding } = createCapturingAiBinding(
      new Response(buildArrayBuffer([]), { status: 500 }),
    );
    await expect(
      synthesizeSpeechWithAura({
        text: 'hola',
        speaker: 'carina',
        aiBinding,
        modelId: '@cf/deepgram/aura-2-es',
      }),
    ).rejects.toThrow('TTS falló con status 500');
  });

  it('throws when the binding does not return a raw Response', async () => {
    const aiBinding = {
      async run() {
        return { response: 'not-a-response' };
      },
    };
    await expect(
      synthesizeSpeechWithAura({
        text: 'hola',
        speaker: 'carina',
        aiBinding,
        modelId: '@cf/deepgram/aura-2-es',
      }),
    ).rejects.toThrow('respuesta raw');
  });

  it('throws when the binding call fails', async () => {
    const aiBinding = {
      async run(): Promise<Record<string, unknown>> {
        throw new Error('boom');
      },
    };
    await expect(
      synthesizeSpeechWithAura({
        text: 'hola',
        speaker: 'carina',
        aiBinding,
        modelId: '@cf/deepgram/aura-2-es',
      }),
    ).rejects.toThrow('TTS falló: boom');
  });
});

describe('auraSpanishSpeakerSchema', () => {
  it('accepts every documented speaker', () => {
    for (const speaker of AURA_SPANISH_SPEAKER_LIST) {
      expect(auraSpanishSpeakerSchema.parse(speaker)).toBe(speaker);
    }
  });

  it('rejects an unknown speaker', () => {
    expect(auraSpanishSpeakerSchema.safeParse('malena').success).toBe(false);
  });
});
