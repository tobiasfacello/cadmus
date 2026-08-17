import { useAgent } from 'agents/react';

import type { CadmusAgentState } from '@/agent/schema';
import type { ConsoleConnection } from '@/connection/schema';

export function useCadmusAgent(connection: ConsoleConnection) {
  return useAgent<CadmusAgentState>({
    host: connection.workerUrl,
    agent: 'cadmus',
    name: connection.deviceName,
    query: { token: connection.secret },
  });
}

export type CadmusAgentHandle = ReturnType<typeof useCadmusAgent>;
