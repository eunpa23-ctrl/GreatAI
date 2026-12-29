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

// Phase 2: Orchestrator & Session Types
export type SessionMode = 'auto' | 'step';

export type SessionStatus =
  | 'idle'
  | 'running'
  | 'waiting_approval'
  | 'waiting_user'
  | 'paused'
  | 'completed'
  | 'failed';

export type AgentRole = 'planner' | 'coder' | 'reviewer';

export interface PipelineRoles {
  planner: AgentId;
  coder: AgentId;
  reviewer: AgentId;
}

export interface WorkflowPreset {
  id: string;
  title: string;
  description: string;
  goal: string;
  defaultCwd: string;
  roles: PipelineRoles;
  maxLoops: number;
  category: 'youtube' | 'general';
}

export type MessageSender = AgentId | 'user' | 'system';

export type MessageRoleTag =
  | '사용자 지시'
  | '기획 지시'
  | '구현 결과'
  | '검수 피드백'
  | '최종 승인'
  | '시스템';

export interface ParsedHandoffResult {
  payload: HandoffPayload;
  source: 'json_block' | 'fallback';
  warning?: string;
}

export interface GitFileChange {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked';
}

export interface GitDiffSnapshot {
  capturedAt: string;
  cwd: string;
  isGitRepo: boolean;
  files: GitFileChange[];
  diffText: string;
  summary: string;
}

export interface SessionMessage {
  id: string;
  sessionId: string;
  turnIndex: number;
  sender: MessageSender;
  roleTag: MessageRoleTag;
  content: string;
  cliCommand?: string;
  exitCode?: number | null;
  durationMs?: number;
  handoff?: HandoffPayload;
  handoffSource?: 'json_block' | 'fallback';
  diffSnapshot?: GitDiffSnapshot;
  createdAt: string;
}

export interface PendingHandoff {
  from: MessageSender;
  to: AgentId;
  instruction: string;
  summary: string;
  reason: 'step_approval' | 'max_loops_reached' | 'paused';
}

export interface Session {
  id: string;
  title: string;
  goal: string;
  cwd: string;
  adapterMode: AdapterMode;
  executionMode: SessionMode;
  roles: PipelineRoles;
  maxLoops: number;
  loopCount: number;
  status: SessionStatus;
  activeAgent?: AgentId;
  pendingHandoff?: PendingHandoff;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionDetail {
  session: Session;
  messages: SessionMessage[];
  latestDiff?: GitDiffSnapshot;
}

export interface CreateSessionRequest {
  title?: string;
  goal: string;
  cwd?: string;
  adapterMode?: AdapterMode;
  executionMode?: SessionMode;
  roles?: Partial<PipelineRoles>;
  maxLoops?: number;
  autoStart?: boolean;
}

export interface UpdateSessionSettingsRequest {
  executionMode?: SessionMode;
  maxLoops?: number;
  roles?: Partial<PipelineRoles>;
}

export interface UserInterventionRequest {
  content: string;
  target?: AgentId | 'auto';
  resume?: boolean;
}

export type SessionStreamEvent =
  | { type: 'session_snapshot'; detail: SessionDetail }
  | { type: 'session_updated'; session: Session }
  | { type: 'message_added'; message: SessionMessage }
  | { type: 'agent_event'; sessionId: string; event: RunEvent }
  | { type: 'diff_updated'; sessionId: string; diff: GitDiffSnapshot }
  | { type: 'approval_required'; sessionId: string; pending: PendingHandoff }
  | { type: 'error'; sessionId: string; message: string };
