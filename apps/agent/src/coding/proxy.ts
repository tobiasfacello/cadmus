import { z } from 'zod';

import { jsonSerializableValueSchema } from '@/tools/types';
import { chatWithWorkersAi, type WorkersAiChatMessage } from '@/voice/llm';

export const CODING_PROXY_PATH_PREFIX = '/coding-llm/v1';
export const CODING_PROXY_TOKEN_TTL_MILLISECONDS = 6 * 60 * 60 * 1000;

// The token is signed with a secret the worker already holds (nothing new to
// provision), and rotating that secret revokes every token that ever reached
// a sandbox. Previously the OpenRouter key itself doubled as this signing
// secret; Workers AI needs no key, so DEVICE_SHARED_SECRET plays that role
// now — an unrelated-purpose secret, but the worker-held/no-new-provisioning
// property is what actually matters here.
async function computeTokenSignature(
  workerSigningSecret: string,
  payloadText: string,
): Promise<string> {
  const signingKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(workerSigningSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signatureBytes = await crypto.subtle.sign(
    'HMAC',
    signingKey,
    new TextEncoder().encode(payloadText),
  );
  return [...new Uint8Array(signatureBytes)]
    .map((byteValue) => byteValue.toString(16).padStart(2, '0'))
    .join('');
}

export async function mintCodingProxyToken(input: {
  readonly instanceId: string;
  readonly workerSigningSecret: string;
  readonly nowMilliseconds: number;
}): Promise<string> {
  const expiresAtMilliseconds =
    input.nowMilliseconds + CODING_PROXY_TOKEN_TTL_MILLISECONDS;
  const payloadText = `${input.instanceId}.${expiresAtMilliseconds}`;
  const signature = await computeTokenSignature(input.workerSigningSecret, payloadText);
  return `${payloadText}.${signature}`;
}

export async function verifyCodingProxyToken(input: {
  readonly token: string;
  readonly workerSigningSecret: string;
  readonly nowMilliseconds: number;
}): Promise<boolean> {
  const lastSeparatorIndex = input.token.lastIndexOf('.');
  if (lastSeparatorIndex <= 0) {
    return false;
  }
  const payloadText = input.token.slice(0, lastSeparatorIndex);
  const presentedSignature = input.token.slice(lastSeparatorIndex + 1);
  const expiresAtMilliseconds = Number(
    payloadText.slice(payloadText.lastIndexOf('.') + 1),
  );
  if (!Number.isFinite(expiresAtMilliseconds)) {
    return false;
  }
  if (input.nowMilliseconds > expiresAtMilliseconds) {
    return false;
  }
  const expectedSignature = await computeTokenSignature(
    input.workerSigningSecret,
    payloadText,
  );
  if (presentedSignature.length !== expectedSignature.length) {
    return false;
  }
  let differenceBits = 0;
  for (
    let characterIndex = 0;
    characterIndex < expectedSignature.length;
    characterIndex += 1
  ) {
    differenceBits |=
      presentedSignature.charCodeAt(characterIndex) ^
      expectedSignature.charCodeAt(characterIndex);
  }
  return differenceBits === 0;
}

const proxyChatMessageSchema = z.union([
  z.object({ role: z.literal('system'), content: z.string() }),
  z.object({ role: z.literal('user'), content: z.string() }),
  z.object({
    role: z.literal('assistant'),
    content: z.string().nullable(),
    tool_calls: z
      .array(
        z.object({
          id: z.string(),
          type: z.literal('function'),
          function: z.object({ name: z.string(), arguments: z.string() }),
        }),
      )
      .optional(),
  }),
  z.object({
    role: z.literal('tool'),
    tool_call_id: z.string(),
    content: z.string(),
  }),
]);

const proxyToolDefinitionSchema = z.object({
  type: z.literal('function'),
  function: z.object({
    name: z.string(),
    description: z.string(),
    parameters: z.record(jsonSerializableValueSchema),
  }),
});

const proxyRequestBodySchema = z.object({
  model: z.string(),
  messages: z.array(proxyChatMessageSchema),
  tools: z.array(proxyToolDefinitionSchema).optional(),
});

// OpenAI-compatible passthrough for the opencode process inside the sandbox:
// opencode's `@ai-sdk/openai-compatible` provider only speaks HTTP, and the
// AI binding is only callable from within this worker's own JS, so this
// route is the bridge — translating the OpenAI chat-completion wire shape
// opencode sends/expects into a `chatWithWorkersAi` call and back.
export async function handleCodingLlmProxyRequest(
  request: Request,
  requestUrl: URL,
  environment: Env,
): Promise<Response> {
  if (
    request.method !== 'POST' ||
    requestUrl.pathname !== `${CODING_PROXY_PATH_PREFIX}/chat/completions`
  ) {
    return new Response('Not found', { status: 404 });
  }
  const authorizationHeader = request.headers.get('authorization') ?? '';
  const presentedToken = authorizationHeader.replace(/^Bearer\s+/i, '');
  const isTokenValid = await verifyCodingProxyToken({
    token: presentedToken,
    workerSigningSecret: environment.DEVICE_SHARED_SECRET,
    nowMilliseconds: Date.now(),
  });
  if (!isTokenValid) {
    return new Response('Unauthorized', { status: 401 });
  }

  const requestBodyText = await request.text();
  let parsedBodyJson: unknown;
  try {
    parsedBodyJson = JSON.parse(requestBodyText);
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  const parsedBody = proxyRequestBodySchema.safeParse(parsedBodyJson);
  if (!parsedBody.success) {
    return new Response('Bad request', { status: 400 });
  }
  if (parsedBody.data.model !== environment.WORKERS_AI_CODING_MODEL) {
    return new Response('Model not allowed', { status: 403 });
  }

  const messageList: readonly WorkersAiChatMessage[] = parsedBody.data.messages;
  const toolDefinitionList = parsedBody.data.tools?.map((tool) => ({
    name: tool.function.name,
    description: tool.function.description,
    parameters: tool.function.parameters,
  }));

  let chatResult: Awaited<ReturnType<typeof chatWithWorkersAi>>;
  try {
    chatResult = await chatWithWorkersAi({
      aiBinding: environment.AI,
      modelId: parsedBody.data.model,
      messageList,
      toolDefinitionList,
    });
  } catch (error) {
    const failureDetail = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: { message: failureDetail } }), {
      status: 502,
      headers: { 'content-type': 'application/json' },
    });
  }

  const responseBody = {
    id: crypto.randomUUID(),
    object: 'chat.completion' as const,
    created: Math.floor(Date.now() / 1000),
    model: parsedBody.data.model,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant' as const,
          content: chatResult.text.length > 0 ? chatResult.text : null,
          tool_calls:
            chatResult.toolCallList.length > 0
              ? chatResult.toolCallList.map((toolCall) => ({
                  id: toolCall.id,
                  type: 'function' as const,
                  function: {
                    name: toolCall.name,
                    arguments: JSON.stringify(toolCall.args),
                  },
                }))
              : undefined,
        },
        finish_reason: chatResult.toolCallList.length > 0 ? 'tool_calls' : 'stop',
      },
    ],
  };
  return new Response(JSON.stringify(responseBody), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}
