import type { AdapterMode, AgentId, DoctorReport } from '@great-ai/shared';
import { AgyAdapter } from './agy.js';
import { ClaudeAdapter } from './claude.js';
import { CodexAdapter } from './codex.js';
import { MockAdapter } from './mock.js';
import type { CliAdapter } from './types.js';

export function createAdapterRegistry(mode: AdapterMode = 'cli'): Record<AgentId, CliAdapter> {
  if (mode === 'mock') {
    return {
      codex: new MockAdapter('codex'),
      agy: new MockAdapter('agy'),
      claude: new MockAdapter('claude'),
    };
  }

  return {
    codex: new CodexAdapter(),
    agy: new AgyAdapter(),
    claude: new ClaudeAdapter(),
  };
}

export async function runDoctor(mode: AdapterMode = 'cli'): Promise<DoctorReport> {
  const registry = createAdapterRegistry(mode);
  const agents = await Promise.all([
    registry.codex.checkHealth(),
    registry.agy.checkHealth(),
    registry.claude.checkHealth(),
  ]);

  return {
    checkedAt: new Date().toISOString(),
    mode,
    agents,
    allReady: agents.every((agent) => agent.installed),
  };
}
