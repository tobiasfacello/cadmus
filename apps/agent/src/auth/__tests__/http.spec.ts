import { describe, expect, it } from 'bun:test';

import { authorizeCadmusHttpRequest } from '@/auth/http';
import { createFakeCadmusEnvironment } from '@/configuration/testing';

describe('authorizeCadmusHttpRequest', () => {
  const environment = createFakeCadmusEnvironment();

  it('rejects a request without a token', async () => {
    const response = await authorizeCadmusHttpRequest(
      new Request('https://cadmus.example/agents/cadmus/desk'),
      environment,
    );
    expect(response?.status).toBe(401);
  });

  it('rejects a request with an unknown token', async () => {
    const response = await authorizeCadmusHttpRequest(
      new Request('https://cadmus.example/agents/cadmus/desk?token=nope'),
      environment,
    );
    expect(response?.status).toBe(401);
  });

  it('passes a request with the dashboard token through', async () => {
    const response = await authorizeCadmusHttpRequest(
      new Request('https://cadmus.example/agents/cadmus/desk?token=dashboard-secret'),
      environment,
    );
    expect(response).toBeUndefined();
  });

  it('passes the MCP OAuth callback through without a token', async () => {
    const response = await authorizeCadmusHttpRequest(
      new Request('https://cadmus.example/agents/cadmus/desk/callback?code=abc'),
      environment,
    );
    expect(response).toBeUndefined();
  });
});
