import { z } from 'zod';

// `Ai.run` is overloaded across many known-model signatures, none of which a
// plain string modelId (this one is a runtime env var, never a literal) can
// select — every call here lands on the untyped fallback overload, so the
// response always comes back as `Record<string, unknown>` regardless of
// which known-model shape the ambient types describe. This narrow,
// non-overloaded restatement of that fallback signature is what makes the
// binding both callable here and fakeable in tests without an unsafe cast.
type WorkersAiRunner = {
  readonly run: (
    modelId: string,
    inputs: Record<string, unknown>,
  ) => Promise<Record<string, unknown>>;
};

const workersAiTranscriptionResponseSchema = z.object({
  text: z.string(),
});

function encodeArrayBufferAsBase64(arrayBuffer: ArrayBuffer): string {
  const byteArray = new Uint8Array(arrayBuffer);
  let binaryString = '';
  for (const byteValue of byteArray) {
    binaryString += String.fromCharCode(byteValue);
  }
  return btoa(binaryString);
}

export async function transcribeAudioWithWorkersAi(input: {
  readonly audioBuffer: ArrayBuffer;
  readonly aiBinding: WorkersAiRunner;
  readonly modelId: string;
  readonly languageCode?: string;
}): Promise<string> {
  let rawResult: unknown;
  try {
    rawResult = await input.aiBinding.run(input.modelId, {
      audio: encodeArrayBufferAsBase64(input.audioBuffer),
      language: input.languageCode ?? 'es',
    });
  } catch (error) {
    const audioKilobytes = Math.round(input.audioBuffer.byteLength / 1024);
    const failureDetail = error instanceof Error ? error.message : String(error);
    throw new Error(`STT falló (${audioKilobytes} kB de audio): ${failureDetail}`, {
      cause: error,
    });
  }

  const payload = workersAiTranscriptionResponseSchema.parse(rawResult);
  const transcript = payload.text.trim();
  if (transcript.length === 0) {
    throw new Error('STT devolvió texto vacío');
  }
  return transcript;
}
