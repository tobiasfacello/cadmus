import { describe, expect, it } from 'bun:test';

import { probeWorkerHealth } from '@/connection/probe';

describe('worker health probe', () => {
  it('reports ok for a healthy cadmus worker', async () => {
    const probeResult = await probeWorkerHealth('https://cadmus.example', async () =>
      Response.json({ ok: true, name: 'cadmus' }),
    );
    expect(probeResult.outcome).toBe('ok');
  });

  it('reports unreachable when fetch throws', async () => {
    const probeResult = await probeWorkerHealth('https://cadmus.example', async () => {
      throw new TypeError('network error');
    });
    expect(probeResult.outcome).toBe('unreachable');
  });

  it('reports not-cadmus for a non-ok response', async () => {
    const probeResult = await probeWorkerHealth(
      'https://cadmus.example',
      async () => new Response('Not found', { status: 404 }),
    );
    expect(probeResult.outcome).toBe('not-cadmus');
  });

  it('reports not-cadmus for a different json shape', async () => {
    const probeResult = await probeWorkerHealth('https://cadmus.example', async () =>
      Response.json({ hello: 'world' }),
    );
    expect(probeResult.outcome).toBe('not-cadmus');
  });

  it('probes the /health path on the given origin', async () => {
    let requestedUrl = '';
    await probeWorkerHealth('https://cadmus.example', async (input) => {
      requestedUrl = String(input);
      return Response.json({ ok: true, name: 'cadmus' });
    });
    expect(requestedUrl).toBe('https://cadmus.example/health');
  });
});
