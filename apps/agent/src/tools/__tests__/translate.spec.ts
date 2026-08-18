import { describe, expect, it } from 'bun:test';

import {
  createFakeCadmusEnvironment,
  createFakeWorkersAiBinding,
} from '@/configuration/testing';
import { translateTool } from '@/tools/translate';

describe('translateTool', () => {
  it('returns translation from Workers AI', async () => {
    const result = await translateTool.handler(
      { text: 'Hola mundo', targetLanguage: 'english' },
      {
        environment: createFakeCadmusEnvironment({
          AI: createFakeWorkersAiBinding(async () => ({ response: 'Hello world' })),
        }),
        nowMilliseconds: 1,
      },
    );
    expect(result.ok).toBe(true);
    expect(result.summary).toBe('Hello world');
    expect(result.data).toMatchObject({
      translatedText: 'Hello world',
      targetLanguage: 'english',
    });
  });

  it('reports empty translation honestly', async () => {
    const result = await translateTool.handler(
      { text: 'Hola mundo', targetLanguage: 'english' },
      {
        environment: createFakeCadmusEnvironment({
          AI: createFakeWorkersAiBinding(async () => ({ response: '   ' })),
        }),
        nowMilliseconds: 1,
      },
    );
    expect(result.ok).toBe(false);
    expect(result.summary).toContain('vacía');
  });
});
