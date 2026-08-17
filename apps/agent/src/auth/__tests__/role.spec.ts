import { describe, expect, it } from 'bun:test';

import {
  DEVICE_CONNECTION_TAG,
  hasDeviceConnectionTag,
  resolveCadmusConnectionRole,
} from '@/auth/role';
import { createFakeCadmusEnvironment } from '@/configuration/testing';

function buildConnectionUrl(token?: string): URL {
  const requestUrl = new URL('https://cadmus.example/agents/cadmus/desk');
  if (token !== undefined) {
    requestUrl.searchParams.set('token', token);
  }
  return requestUrl;
}

describe('cadmus connection role', () => {
  const environment = createFakeCadmusEnvironment();

  it('resolves the device secret to the device role', async () => {
    await expect(
      resolveCadmusConnectionRole(buildConnectionUrl('secret'), environment),
    ).resolves.toBe('device');
  });

  it('resolves the dashboard secret to the dashboard role', async () => {
    await expect(
      resolveCadmusConnectionRole(buildConnectionUrl('dashboard-secret'), environment),
    ).resolves.toBe('dashboard');
  });

  it('rejects an unknown or absent token', async () => {
    await expect(
      resolveCadmusConnectionRole(buildConnectionUrl('nope'), environment),
    ).resolves.toBeNull();
    await expect(
      resolveCadmusConnectionRole(buildConnectionUrl(), environment),
    ).resolves.toBeNull();
    await expect(
      resolveCadmusConnectionRole(buildConnectionUrl(''), environment),
    ).resolves.toBeNull();
  });

  it('admits only the device to device-only session replay', () => {
    expect(hasDeviceConnectionTag([DEVICE_CONNECTION_TAG])).toBe(true);
    expect(hasDeviceConnectionTag(['dashboard'])).toBe(false);
    expect(hasDeviceConnectionTag([])).toBe(false);
  });

  it('rejects every token when the matching secret is unset', async () => {
    const environmentWithoutSecrets = createFakeCadmusEnvironment({
      DEVICE_SHARED_SECRET: '',
      DASHBOARD_SHARED_SECRET: '',
    });
    await expect(
      resolveCadmusConnectionRole(buildConnectionUrl(''), environmentWithoutSecrets),
    ).resolves.toBeNull();
    await expect(
      resolveCadmusConnectionRole(
        buildConnectionUrl('dashboard-secret'),
        environmentWithoutSecrets,
      ),
    ).resolves.toBeNull();
  });
});
