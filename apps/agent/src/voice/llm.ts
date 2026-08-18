import { z } from 'zod';

import {
  jsonSerializableValueSchema,
  type JsonSerializableValue,
  type ToolDefinition,
} from '@/tools/types';

// See src/voice/stt.ts for why this narrow, non-overloaded restatement of
// `Ai.run`'s fallback signature exists instead of using `Ai` directly.
type WorkersAiRunner = {
  readonly run: (
    modelId: string,
    inputs: Record<string, unknown>,
  ) => Promise<Record<string, unknown>>;
};

export type WorkersAiToolCall = {
  readonly id: string;
  readonly name: string;
  readonly args: JsonSerializableValue;
};

export type WorkersAiChatMessage =
  | { readonly role: 'system'; readonly content: string }
  | { readonly role: 'user'; readonly content: string }
  | {
      readonly role: 'assistant';
      readonly content: string | null;
      readonly tool_calls?: readonly {
        readonly id: string;
        readonly type: 'function';
        readonly function: {
          readonly name: string;
          readonly arguments: string;
        };
      }[];
    }
  | {
      readonly role: 'tool';
      readonly tool_call_id: string;
      readonly content: string;
    };

export type WorkersAiChatResult = {
  readonly text: string;
  readonly toolCallList: readonly WorkersAiToolCall[];
};

// Workers AI's own AiTextGenerationOutput type documents two shapes for a
// returned tool call side by side ("new": id + type + nested function with a
// JSON-string arguments; "legacy": a flat name + already-parsed arguments).
// llama-4-scout-17b-16e-instruct isn't in the locally generated model catalog, so its
// exact shape can't be pinned from types alone — both are accepted here and
// normalized into one contract.
const workersAiNewToolCallSchema = z.object({
  id: z.string(),
  type: z.literal('function'),
  function: z.object({
    name: z.string(),
    arguments: z.string(),
  }),
});

const workersAiLegacyToolCallSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  arguments: jsonSerializableValueSchema.optional(),
});

const workersAiChatResponseSchema = z.object({
  response: z.string().nullable().optional(),
  tool_calls: z
    .array(z.union([workersAiNewToolCallSchema, workersAiLegacyToolCallSchema]))
    .optional(),
});

type WorkersAiRawToolCall =
  | z.infer<typeof workersAiNewToolCallSchema>
  | z.infer<typeof workersAiLegacyToolCallSchema>;

function normalizeWorkersAiToolCall(
  rawToolCall: WorkersAiRawToolCall,
  toolCallIndex: number,
): WorkersAiToolCall {
  if ('type' in rawToolCall) {
    const argumentsText = rawToolCall.function.arguments;
    const parsedArguments = jsonSerializableValueSchema.parse(
      JSON.parse(argumentsText === '' ? '{}' : argumentsText),
    );
    return { id: rawToolCall.id, name: rawToolCall.function.name, args: parsedArguments };
  }
  return {
    id: rawToolCall.id ?? `workers-ai-tool-call-${toolCallIndex}`,
    name: rawToolCall.name,
    args: rawToolCall.arguments ?? null,
  };
}

export function buildWorkersAiSystemPrompt(input: {
  readonly soulSystemPrompt: string;
  readonly memoryContentList: readonly string[];
  readonly isFocusActive: boolean;
}): string {
  const memoryBlock =
    input.memoryContentList.length === 0
      ? 'Sin memorias relevantes.'
      : input.memoryContentList.map((content) => `- ${content}`).join('\n');
  const focusBlock = input.isFocusActive
    ? 'Focus activo: evitá announces ruidosos; sé breve.'
    : 'Focus inactivo.';

  return [
    input.soulSystemPrompt,
    '',
    'Memorias relevantes:',
    memoryBlock,
    '',
    focusBlock,
  ].join('\n');
}

export function buildSemanticMemoryPromptNote(
  semanticMemoryContentList: readonly string[],
): string {
  if (semanticMemoryContentList.length === 0) {
    return '';
  }
  const semanticMemoryBlock = semanticMemoryContentList
    .map((content) => `- ${content}`)
    .join('\n');
  return `\n\nRecall semántico (Vectorize):\n${semanticMemoryBlock}`;
}

export async function chatWithWorkersAi(input: {
  readonly aiBinding: WorkersAiRunner;
  readonly modelId: string;
  readonly messageList: readonly WorkersAiChatMessage[];
  readonly toolDefinitionList?: readonly Pick<
    ToolDefinition,
    'name' | 'description' | 'parameters'
  >[];
  // Workers AI's streaming wire format for an unrecognized model id can't be
  // verified against the live model catalog, so this never actually streams:
  // the callback still fires, once, with the complete text, so callers that
  // rely on eventually receiving the full reply keep working. This trades
  // away the "start speaking the first sentence early" latency win — see the
  // migration report.
  readonly onTextDelta?: (deltaText: string) => void;
}): Promise<WorkersAiChatResult> {
  const toolDefinitionPayloadList =
    input.toolDefinitionList !== undefined && input.toolDefinitionList.length > 0
      ? input.toolDefinitionList.map((toolDefinition) => ({
          type: 'function' as const,
          function: {
            name: toolDefinition.name,
            description: toolDefinition.description,
            parameters: toolDefinition.parameters,
          },
        }))
      : undefined;

  const requestInputs: Record<string, unknown> = {
    messages: input.messageList,
    ...(toolDefinitionPayloadList !== undefined
      ? { tools: toolDefinitionPayloadList }
      : {}),
  };

  let rawResult: unknown;
  try {
    rawResult = await input.aiBinding.run(input.modelId, requestInputs);
  } catch (error) {
    const failureDetail = error instanceof Error ? error.message : String(error);
    throw new Error(`LLM falló: ${failureDetail}`, { cause: error });
  }

  const payload = workersAiChatResponseSchema.parse(rawResult);
  const toolCallList = (payload.tool_calls ?? []).map((rawToolCall, toolCallIndex) =>
    normalizeWorkersAiToolCall(rawToolCall, toolCallIndex),
  );
  const text = (payload.response ?? '').trim();

  if (text.length > 0) {
    input.onTextDelta?.(text);
  }

  return { text, toolCallList };
}
