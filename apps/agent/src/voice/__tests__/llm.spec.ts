import { describe, expect, it } from 'bun:test';

import { buildWorkersAiSystemPrompt, chatWithWorkersAi } from '@/voice/llm';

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

describe('buildWorkersAiSystemPrompt', () => {
  it('lists memories when present', () => {
    const prompt = buildWorkersAiSystemPrompt({
      soulSystemPrompt: 'Sos Cadmus.',
      memoryContentList: ['toma mate', 'vive en Buenos Aires'],
      isFocusActive: false,
    });
    expect(prompt).toContain('toma mate');
    expect(prompt).toContain('vive en Buenos Aires');
    expect(prompt).toContain('Focus inactivo.');
  });

  it('notes the absence of memories and an active focus', () => {
    const prompt = buildWorkersAiSystemPrompt({
      soulSystemPrompt: 'Sos Cadmus.',
      memoryContentList: [],
      isFocusActive: true,
    });
    expect(prompt).toContain('Sin memorias relevantes.');
    expect(prompt).toContain('Focus activo');
  });
});

describe('chatWithWorkersAi', () => {
  it('sends the model, messages and no tools when none are given', async () => {
    const { aiBinding, callList } = createCapturingAiBinding({ response: 'hola' });

    const result = await chatWithWorkersAi({
      aiBinding,
      modelId: '@cf/meta/llama-4-scout-17b-16e-instruct',
      messageList: [{ role: 'user', content: 'hola' }],
    });

    expect(result.text).toBe('hola');
    expect(result.toolCallList).toEqual([]);
    expect(callList).toHaveLength(1);
    expect(callList[0].modelId).toBe('@cf/meta/llama-4-scout-17b-16e-instruct');
    expect(callList[0].inputs.messages).toEqual([{ role: 'user', content: 'hola' }]);
    expect(callList[0].inputs.tools).toBeUndefined();
  });

  it('includes a tools payload when tool definitions are given', async () => {
    const { aiBinding, callList } = createCapturingAiBinding({ response: 'listo' });

    await chatWithWorkersAi({
      aiBinding,
      modelId: 'model-x',
      messageList: [{ role: 'user', content: 'hacé algo' }],
      toolDefinitionList: [
        { name: 'weather_now', description: 'clima', parameters: { type: 'object' } },
      ],
    });

    const tools = callList[0].inputs.tools as readonly {
      readonly function: { readonly name: string };
    }[];
    expect(tools[0]?.function.name).toBe('weather_now');
  });

  it('maps the new-shape tool_calls into toolCallList with parsed args', async () => {
    const { aiBinding } = createCapturingAiBinding({
      response: null,
      tool_calls: [
        {
          id: 'call-1',
          type: 'function',
          function: {
            name: 'weather_now',
            arguments: '{"locationQuery":"Rosario"}',
          },
        },
      ],
    });

    const result = await chatWithWorkersAi({
      aiBinding,
      modelId: 'model-x',
      messageList: [{ role: 'user', content: 'clima en Rosario' }],
    });

    expect(result.text).toBe('');
    expect(result.toolCallList).toEqual([
      { id: 'call-1', name: 'weather_now', args: { locationQuery: 'Rosario' } },
    ]);
  });

  it('maps the legacy-shape tool_calls into toolCallList', async () => {
    const { aiBinding } = createCapturingAiBinding({
      tool_calls: [{ name: 'weather_now', arguments: { locationQuery: 'Rosario' } }],
    });

    const result = await chatWithWorkersAi({
      aiBinding,
      modelId: 'model-x',
      messageList: [{ role: 'user', content: 'clima en Rosario' }],
    });

    expect(result.toolCallList).toEqual([
      {
        id: 'workers-ai-tool-call-0',
        name: 'weather_now',
        args: { locationQuery: 'Rosario' },
      },
    ]);
  });

  it('throws when the binding call fails', async () => {
    const aiBinding = createFailingAiBinding('boom');
    await expect(
      chatWithWorkersAi({
        aiBinding,
        modelId: 'model-x',
        messageList: [{ role: 'user', content: 'hola' }],
      }),
    ).rejects.toThrow('LLM falló');
  });

  it('fires onTextDelta once with the complete text', async () => {
    const { aiBinding } = createCapturingAiBinding({ response: 'Hola mundo.' });
    const deltaList: string[] = [];

    const result = await chatWithWorkersAi({
      aiBinding,
      modelId: 'model-x',
      messageList: [{ role: 'user', content: 'hola' }],
      onTextDelta: (deltaText: string) => {
        deltaList.push(deltaText);
      },
    });

    expect(deltaList).toEqual(['Hola mundo.']);
    expect(result.text).toBe('Hola mundo.');
  });

  it('does not fire onTextDelta for an empty reply', async () => {
    const { aiBinding } = createCapturingAiBinding({
      tool_calls: [{ name: 'weather_now', arguments: {} }],
    });
    const deltaList: string[] = [];

    await chatWithWorkersAi({
      aiBinding,
      modelId: 'model-x',
      messageList: [{ role: 'user', content: 'clima' }],
      onTextDelta: (deltaText: string) => {
        deltaList.push(deltaText);
      },
    });

    expect(deltaList).toEqual([]);
  });

  it('throws when the response does not match the expected schema', async () => {
    const { aiBinding } = createCapturingAiBinding({ tool_calls: [{ bogus: true }] });
    await expect(
      chatWithWorkersAi({
        aiBinding,
        modelId: 'model-x',
        messageList: [{ role: 'user', content: 'hola' }],
      }),
    ).rejects.toThrow();
  });
});
