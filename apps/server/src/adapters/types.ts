import type {
  AdapterMode,
  AgentHealth,
  AgentId,
  RunEvent,
  RunResult,
} from '@great-ai/shared';

export interface AdapterRunOptions {
  prompt: string;
  cwd?: string;
  onEvent?: (event: RunEvent) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface CliAdapter {
  readonly id: AgentId;
  readonly name: string;
  readonly command: string;
  readonly mode: AdapterMode;
  checkHealth(): Promise<AgentHealth>;
  run(options: AdapterRunOptions): Promise<RunResult>;
}
