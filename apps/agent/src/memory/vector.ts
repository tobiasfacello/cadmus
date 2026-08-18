import { z } from 'zod';

// See src/voice/stt.ts for why this narrow, non-overloaded restatement of
// `Ai.run`'s fallback signature exists instead of using `Ai` directly.
type WorkersAiRunner = {
  readonly run: (
    modelId: string,
    inputs: Record<string, unknown>,
  ) => Promise<Record<string, unknown>>;
};

const workersAiEmbeddingResponseSchema = z.object({
  data: z.array(z.array(z.number())).min(1),
});

const memoryVectorMetadataSchema = z.object({
  content: z.string(),
});

export type MemoryVectorMatch = {
  readonly id: string;
  readonly content: string;
  readonly score: number;
};

export async function embedTextWithWorkersAi(input: {
  readonly aiBinding: WorkersAiRunner;
  readonly modelId: string;
  readonly text: string;
}): Promise<number[]> {
  let rawResult: unknown;
  try {
    rawResult = await input.aiBinding.run(input.modelId, { text: input.text });
  } catch (error) {
    const failureDetail = error instanceof Error ? error.message : String(error);
    throw new Error(`Embedding falló: ${failureDetail}`, { cause: error });
  }

  const payload = workersAiEmbeddingResponseSchema.parse(rawResult);
  return payload.data[0];
}

export async function upsertMemoryVector(input: {
  readonly vectorizeIndex: VectorizeIndex;
  readonly memoryId: string;
  readonly content: string;
  readonly values: number[];
  readonly deviceId: string;
}): Promise<void> {
  await input.vectorizeIndex.upsert([
    {
      id: input.memoryId,
      values: input.values,
      namespace: input.deviceId,
      metadata: {
        content: input.content.slice(0, 2048),
      },
    },
  ]);
}

export async function queryMemoryVectors(input: {
  readonly vectorizeIndex: VectorizeIndex;
  readonly values: number[];
  readonly deviceId: string;
  readonly topK?: number;
}): Promise<readonly MemoryVectorMatch[]> {
  const queryResult = await input.vectorizeIndex.query(input.values, {
    topK: input.topK ?? 5,
    namespace: input.deviceId,
    returnMetadata: 'all',
  });

  return queryResult.matches.map((match) => {
    const parsedMetadata = memoryVectorMetadataSchema.safeParse(match.metadata);
    return {
      id: match.id,
      content: parsedMetadata.success ? parsedMetadata.data.content : '',
      score: match.score,
    };
  });
}

export async function recallSemanticMemoryContent(input: {
  readonly vectorizeIndex: VectorizeIndex | undefined;
  readonly aiBinding: WorkersAiRunner;
  readonly embeddingModelId: string;
  readonly queryText: string;
  readonly deviceId: string;
  readonly topK?: number;
}): Promise<readonly string[]> {
  if (input.vectorizeIndex === undefined || input.queryText.trim().length === 0) {
    return [];
  }

  try {
    const values = await embedTextWithWorkersAi({
      aiBinding: input.aiBinding,
      modelId: input.embeddingModelId,
      text: input.queryText,
    });
    const matchList = await queryMemoryVectors({
      vectorizeIndex: input.vectorizeIndex,
      values,
      deviceId: input.deviceId,
      topK: input.topK,
    });
    return matchList
      .filter((match) => match.content.length > 0)
      .map((match) => match.content);
  } catch {
    return [];
  }
}
