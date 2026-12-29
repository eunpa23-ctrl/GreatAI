export type AgentId = 'codex' | 'agy' | 'claude';

export type AdapterMode = 'cli' | 'mock';

export type HandoffTarget = AgentId | 'user' | 'done';

export interface HandoffPayload {
  next: HandoffTarget;
  status: 'continue' | 'done' | 'needs_user';
  summary: string;
  instruction: string;
}

export interface AgentHealth {
  id: AgentId;
  name: string;
  command: string;
  installed: boolean;
  version?: string;
  resolvedPath?: string;
  message: string;
}

export interface DoctorReport {
  checkedAt: string;
  mode: AdapterMode;
  agents: AgentHealth[];
  allReady: boolean;
}

export type RunEvent =
  | {
      type: 'start';
      agent: AgentId;
      mode: AdapterMode;
      command: string;
      args: string[];
      timestamp: string;
    }
  | {
      type: 'stdout';
      agent: AgentId;
      chunk: string;
      timestamp: string;
    }
  | {
      type: 'stderr';
      agent: AgentId;
      chunk: string;
      timestamp: string;
    }
  | {
      type: 'exit';
      agent: AgentId;
      exitCode: number | null;
      durationMs: number;
      aborted: boolean;
      timestamp: string;
    };

export interface RunRequest {
  agent: AgentId;
  prompt: string;
  cwd?: string;
  mode?: AdapterMode;
  timeoutMs?: number;
}

export interface RunResult {
  agent: AgentId;
  mode: AdapterMode;
  command: string;
  args: string[];
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
  aborted: boolean;
}
