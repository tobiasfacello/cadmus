import { describe, expect, it } from 'bun:test';

import {
  handleCodingLlmProxyRequest,
  mintCodingProxyToken,
  verifyCodingProxyToken,
} from '@/coding/proxy';
import {
  createFakeCadmusEnvironment,
  createFakeWorkersAiBinding,
} from '@/configuration/testing';

const DEVICE_SHARED_SECRET = 'dev-signing-secret';
const CODING_MODEL_ID = '@cf/meta/llama-4-scout-17b-16e-instruct';

describe('coding proxy tokens', () => {
  it('accepts a freshly minted token and rejects it after expiry', async () => {
    const token = await mintCodingProxyToken({
      instanceId: 'wf-1',
      workerSigningSecret: DEVICE_SHARED_SECRET,
      nowMilliseconds: 1_000,
    });

    expect(
      await verifyCodingProxyToken({
        token,
        workerSigningSecret: DEVICE_SHARED_SECRET,
        nowMilliseconds: 2_000,
      }),
    ).toBe(true);
    expect(
      await verifyCodingProxyToken({
        token,
        workerSigningSecret: DEVICE_SHARED_SECRET,
        nowMilliseconds: 1_000 + 7 * 60 * 60 * 1000,
      }),
    ).toBe(false);
  });

  it('rejects a tampered token and a token signed with another secret', async () => {
    const token = await mintCodingProxyToken({
      instanceId: 'wf-1',
      workerSigningSecret: DEVICE_SHARED_SECRET,
      nowMilliseconds: 1_000,
    });

    expect(
      await verifyCodingProxyToken({
        token: token.replace('wf-1', 'wf-2'),
        workerSigningSecret: DEVICE_SHARED_SECRET,
        nowMilliseconds: 2_000,
      }),
    ).toBe(false);
    expect(
      await verifyCodingProxyToken({
        token,
        workerSigningSecret: 'another-secret',
        nowMilliseconds: 2_000,
      }),
    ).toBe(false);
    expect(
      await verifyCodingProxyToken({
        token: 'garbage',
        workerSigningSecret: DEVICE_SHARED_SECRET,
        nowMilliseconds: 2_000,
      }),
    ).toBe(false);
  });
});

describe('handleCodingLlmProxyRequest', () => {
  async function buildAuthorizedRequest(requestBody: unknown): Promise<Request> {
    const token = await mintCodingProxyToken({
      instanceId: 'wf-1',
      workerSigningSecret: DEVICE_SHARED_SECRET,
      nowMilliseconds: Date.now(),
    });
    return new Request('https://cadmus.example/coding-llm/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(requestBody),
    });
  }

  function buildEnvironment(aiResponse: Record<string, unknown>) {
    return createFakeCadmusEnvironment({
      DEVICE_SHARED_SECRET,
      WORKERS_AI_CODING_MODEL: CODING_MODEL_ID,
      AI: createFakeWorkersAiBinding(async () => aiResponse),
    });
  }

  it('answers an authorized request by calling Workers AI', async () => {
    const environment = buildEnvironment({ response: 'listo' });
    const request = await buildAuthorizedRequest({
      model: CODING_MODEL_ID,
      messages: [{ role: 'user', content: 'hola' }],
    });
    const response = await handleCodingLlmProxyRequest(
      request,
      new URL(request.url),
      environment,
    );

    expect(response.status).toBe(200);
    const responseBody = (await response.json()) as {
      readonly choices: readonly {
        readonly message: { readonly content: string | null };
        readonly finish_reason: string;
      }[];
    };
    expect(responseBody.choices[0].message.content).toBe('listo');
    expect(responseBody.choices[0].finish_reason).toBe('stop');
  });

  it('translates a tool_calls reply into the OpenAI-shaped response', async () => {
    const environment = buildEnvironment({
      tool_calls: [
        {
          id: 'call-1',
          type: 'function',
          function: { name: 'read_file', arguments: '{"path":"README.md"}' },
        },
      ],
    });
    const request = await buildAuthorizedRequest({
      model: CODING_MODEL_ID,
      messages: [{ role: 'user', content: 'leé el readme' }],
      tools: [
        {
          type: 'function',
          function: {
            name: 'read_file',
            description: 'lee un archivo',
            parameters: { type: 'object', properties: {}, required: [] },
          },
        },
      ],
    });
    const response = await handleCodingLlmProxyRequest(
      request,
      new URL(request.url),
      environment,
    );

    expect(response.status).toBe(200);
    const responseBody = (await response.json()) as {
      readonly choices: readonly {
        readonly message: {
          readonly tool_calls?: readonly {
            readonly function: { readonly name: string; readonly arguments: string };
          }[];
        };
        readonly finish_reason: string;
      }[];
    };
    expect(responseBody.choices[0].finish_reason).toBe('tool_calls');
    expect(responseBody.choices[0].message.tool_calls?.[0]?.function.name).toBe(
      'read_file',
    );
  });

  it('rejects a missing token, a foreign model, and a stray path', async () => {
    const environment = buildEnvironment({ response: '' });
    const unauthorizedRequest = new Request(
      'https://cadmus.example/coding-llm/v1/chat/completions',
      { method: 'POST', body: '{}' },
    );
    const unauthorizedResponse = await handleCodingLlmProxyRequest(
      unauthorizedRequest,
      new URL(unauthorizedRequest.url),
      environment,
    );
    expect(unauthorizedResponse.status).toBe(401);

    const missingModelRequest = await buildAuthorizedRequest({ messages: [] });
    const missingModelResponse = await handleCodingLlmProxyRequest(
      missingModelRequest,
      new URL(missingModelRequest.url),
      environment,
    );
    expect(missingModelResponse.status).toBe(400);

    const foreignModelRequest = await buildAuthorizedRequest({
      model: 'openai/gpt-5',
      messages: [],
    });
    const foreignModelResponse = await handleCodingLlmProxyRequest(
      foreignModelRequest,
      new URL(foreignModelRequest.url),
      environment,
    );
    expect(foreignModelResponse.status).toBe(403);

    const strayPathRequest = new Request('https://cadmus.example/coding-llm/v1/models', {
      method: 'POST',
      body: '{}',
    });
    const strayPathResponse = await handleCodingLlmProxyRequest(
      strayPathRequest,
      new URL(strayPathRequest.url),
      environment,
    );
    expect(strayPathResponse.status).toBe(404);
  });
});
