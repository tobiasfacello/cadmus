import { formatCurrentDateTimeForPrompt } from '@/persona/clock';
import { chatWithWorkersAi } from '@/voice/llm';

// Perplexity Sonar (the previous provider here) plans and runs its own
// multi-source web searches and returns a cited report in one call. Workers
// AI has no equivalent live-grounded research model, so this now runs the
// same general-purpose model as every other chat call: it can still write a
// structured report from what it already knows, but it no longer actually
// browses the web, so treat citations/dates in the output as unverified.
// See documentation/capabilities/research.md.
type DeepResearchChatRequest = Parameters<typeof chatWithWorkersAi>[0];

export async function runDeepResearchWithWorkersAi(input: {
  readonly aiBinding: Ai;
  readonly modelId: string;
  readonly prompt: string;
  readonly nowMilliseconds: number;
}): Promise<string> {
  const chatRequest: DeepResearchChatRequest = {
    aiBinding: input.aiBinding,
    modelId: input.modelId,
    messageList: [
      {
        role: 'system',
        content:
          `Sos Cadmus en modo deep research. Hoy es ${formatCurrentDateTimeForPrompt(input.nowMilliseconds)}. ` +
          'No tenés acceso a la web en este modo: respondé solo con lo que ya sabés y decilo explícitamente. Escribí un informe en markdown en español: resumen ejecutivo, hallazgos, matices/contradicciones, y una sección de advertencia aclarando que no se verificaron fuentes en vivo.',
      },
      { role: 'user', content: input.prompt },
    ],
  };
  const chatResult = await chatWithWorkersAi(chatRequest);
  return chatResult.text.trim();
}
