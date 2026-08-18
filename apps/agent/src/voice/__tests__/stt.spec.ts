import { describe, expect, it } from 'bun:test';

import { transcribeAudioWithWorkersAi } from '@/voice/stt';

type CapturedRunCall = {
  readonly modelId: string;
  readonly inputs: Record<string, unknown>;
};

function createCapturingAiBinding(responseBody: Record<string, unknown>) {
  const callList: CapturedRunCall[] = [];
  const aiBinding = {
    async run(modelId: string, inputs: Record<string, unknown>) {
      callList.push({ modelId, inputs });
      return responseBody;
    },
  };
  return { aiBinding, callList };
}

function createFailingAiBinding(failureDetail: string) {
  return {
    async run(): Promise<Record<string, unknown>> {
      throw new Error(failureDetail);
    },
  };
}

describe('transcribeAudioWithWorkersAi', () => {
  it('base64-encodes the audio and defaults the language', async () => {
    const { aiBinding, callList } = createCapturingAiBinding({
      text: '  hola apolo  ',
    });

    const transcript = await transcribeAudioWithWorkersAi({
      audioBuffer: new Uint8Array([1, 2, 3]).buffer,
      aiBinding,
      modelId: '@cf/openai/whisper-large-v3-turbo',
    });

    expect(transcript).toBe('hola apolo');
    expect(callList).toHaveLength(1);
    expect(callList[0].modelId).toBe('@cf/openai/whisper-large-v3-turbo');
    expect(callList[0].inputs.language).toBe('es');
    expect(callList[0].inputs.audio).toBe(btoa('\x01\x02\x03'));
  });

  it('honors an explicit language', async () => {
    const { aiBinding, callList } = createCapturingAiBinding({ text: 'hi' });

    await transcribeAudioWithWorkersAi({
      audioBuffer: new Uint8Array([9]).buffer,
      aiBinding,
      modelId: '@cf/openai/whisper-large-v3-turbo',
      languageCode: 'en',
    });

    expect(callList[0].inputs.language).toBe('en');
  });

  it('throws when the binding call fails', async () => {
    const aiBinding = createFailingAiBinding('boom');
    await expect(
      transcribeAudioWithWorkersAi({
        audioBuffer: new ArrayBuffer(0),
        aiBinding,
        modelId: '@cf/openai/whisper-large-v3-turbo',
      }),
    ).rejects.toThrow('STT falló');
  });

  it('throws when the transcript is empty', async () => {
    const { aiBinding } = createCapturingAiBinding({ text: '   ' });
    await expect(
      transcribeAudioWithWorkersAi({
        audioBuffer: new ArrayBuffer(0),
        aiBinding,
        modelId: '@cf/openai/whisper-large-v3-turbo',
      }),
    ).rejects.toThrow('STT devolvió texto vacío');
  });

  it('throws when the response does not match the expected schema', async () => {
    const { aiBinding } = createCapturingAiBinding({ text: 42 });
    await expect(
      transcribeAudioWithWorkersAi({
        audioBuffer: new ArrayBuffer(0),
        aiBinding,
        modelId: '@cf/openai/whisper-large-v3-turbo',
      }),
    ).rejects.toThrow();
  });
});
