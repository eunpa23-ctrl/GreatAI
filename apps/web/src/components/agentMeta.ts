import type { AgentId, MessageSender, SessionStatus } from '@great-ai/shared';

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
    cli: 'agy',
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

export interface PresetItem {
  id: string;
  title: string;
  goal: string;
  cwd: string;
}

export const SESSION_PRESETS: PresetItem[] = [
  {
    id: 'youtube-shorts',
    title: '유튜브 쇼츠 자동 컷편집 & 자막기',
    goal: '긴 촬영 원본 영상에서 무음 구간을 자동으로 제거하고 9:16 유튜브 쇼츠용 한글 자막을 입혀주는 파이썬 도구를 설계·구현·검수해줘.',
    cwd: '~/projects/youtube-auto-shorts',
  },
  {
    id: 'youtube-highlight',
    title: '유튜브 롱폼 하이라이트 클립 추출기',
    goal: '1시간 분량 유튜브 롱폼 영상에서 오디오 에너지 피크와 채팅 반응이 몰리는 Top 5 하이라이트 구간을 자동으로 추출하는 도구를 만들어줘.',
    cwd: '~/projects/yt-highlight-extractor',
  },
];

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
