import {
  WORKFLOW_PRESETS,
  type AgentId,
  type MessageSender,
  type PipelineRoles,
  type SessionStatus,
  type WorkflowPreset,
} from '@great-ai/shared';

export interface AgentMeta {
  id: MessageSender;
  name: string;
  shortName: string;
  cli: string;
  subscription: string;
  accentVar: string;
  accentClass: string;
}

export const AGENT_ORDER: AgentId[] = ['codex', 'agy', 'claude'];

export const AGENT_META: Record<MessageSender, AgentMeta> = {
  codex: {
    id: 'codex',
    name: 'Codex CLI',
    shortName: 'Codex',
    cli: 'codex exec',
    subscription: 'ChatGPT 구독',
    accentVar: 'var(--accent-codex)',
    accentClass: 'accent-codex',
  },
  agy: {
    id: 'agy',
    name: 'Antigravity',
    shortName: 'Antigravity',
    cli: 'agy -p',
    subscription: 'Google AI 구독',
    accentVar: 'var(--accent-agy)',
    accentClass: 'accent-agy',
  },
  claude: {
    id: 'claude',
    name: 'Claude Code',
    shortName: 'Claude Code',
    cli: 'claude -p',
    subscription: 'Claude 구독',
    accentVar: 'var(--accent-claude)',
    accentClass: 'accent-claude',
  },
  user: {
    id: 'user',
    name: '오오은파',
    shortName: '사용자',
    cli: '직접 입력',
    subscription: '로컬 호스트',
    accentVar: 'var(--accent-user)',
    accentClass: 'accent-user',
  },
  system: {
    id: 'system',
    name: '시스템',
    shortName: '시스템',
    cli: 'orchestrator',
    subscription: '내부 엔진',
    accentVar: 'var(--text-muted)',
    accentClass: 'accent-system',
  },
};

export { WORKFLOW_PRESETS };
export type { WorkflowPreset };

export function formatRoleChain(roles: PipelineRoles): string {
  return `${AGENT_META[roles.planner].shortName} → ${AGENT_META[roles.coder].shortName} → ${AGENT_META[roles.reviewer].shortName}`;
}

export function formatSessionStatus(status: SessionStatus): {
  label: string;
  tone: 'neutral' | 'active' | 'warning' | 'success' | 'error';
} {
  switch (status) {
    case 'running':
      return { label: '진행중', tone: 'active' };
    case 'waiting_approval':
      return { label: '승인대기', tone: 'warning' };
    case 'waiting_user':
      return { label: '응답대기', tone: 'warning' };
    case 'paused':
      return { label: '일시정지', tone: 'neutral' };
    case 'completed':
      return { label: '완료', tone: 'success' };
    case 'failed':
      return { label: '오류', tone: 'error' };
    case 'idle':
    default:
      return { label: '대기', tone: 'neutral' };
  }
}

export function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('ko-KR', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

export function stripTrailingHandoffJson(content: string): {
  body: string;
  rawJson?: string;
} {
  const regex = /\s*```(?:json)?\s*([\s\S]*?)```\s*$/i;
  const match = content.match(regex);
  if (!match) {
    return { body: content.trim() };
  }

  const candidate = match[1].trim();
  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && ('next' in parsed || 'status' in parsed)) {
      const body = content.slice(0, match.index).trim();
      return { body: body || content.trim(), rawJson: candidate };
    }
  } catch {
    // Keep content intact if trailing block is not valid handoff JSON.
  }

  return { body: content.trim() };
}

export function formatTargetLabel(target: string): string {
  if (target === 'done') return '완료';
  if (target === 'user') return '사용자';
  return AGENT_META[target as MessageSender]?.name ?? target;
}
