import type {
  AgentId,
  HandoffPayload,
  HandoffTarget,
  ParsedHandoffResult,
  PipelineRoles,
} from '@great-ai/shared';

const VALID_TARGETS = new Set<HandoffTarget>(['codex', 'agy', 'claude', 'user', 'done']);
const VALID_STATUSES = new Set<HandoffPayload['status']>(['continue', 'done', 'needs_user']);

function normalizeTarget(raw: unknown): HandoffTarget | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'antigravity') return 'agy';
  if (cleaned === 'claude-code' || cleaned === 'claude_code') return 'claude';
  if (cleaned === 'gpt' || cleaned === 'openai') return 'codex';
  if (VALID_TARGETS.has(cleaned as HandoffTarget)) {
    return cleaned as HandoffTarget;
  }
  return null;
}

function normalizeStatus(raw: unknown): HandoffPayload['status'] | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (VALID_STATUSES.has(cleaned as HandoffPayload['status'])) {
    return cleaned as HandoffPayload['status'];
  }
  return null;
}

function firstSummaryLine(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('```'));
  if (!line) return '응답 요약 없음';
  return line.length > 120 ? `${line.slice(0, 117)}...` : line;
}

function truncateInstruction(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '이전 출력을 참고하여 다음 단계를 진행하세요.';
  return trimmed.length > 1500 ? `${trimmed.slice(0, 1497)}...` : trimmed;
}

function tryParseHandoffObject(rawText: string, fallbackText: string): HandoffPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  const hasNext = 'next' in record;
  const hasStatus = 'status' in record;
  if (!hasNext && !hasStatus) return null;

  let next = normalizeTarget(record.next);
  let status = normalizeStatus(record.status);

  if (!next && status === 'done') next = 'done';
  if (!next && status === 'needs_user') next = 'user';
  if (!next) return null;

  // Reconcile status and next consistently.
  if (next === 'done') {
    status = 'done';
  } else if (next === 'user') {
    status = 'needs_user';
  } else if (!status || status === 'done' || status === 'needs_user') {
    status = 'continue';
  }

  const summary =
    typeof record.summary === 'string' && record.summary.trim().length > 0
      ? record.summary.trim().slice(0, 200)
      : firstSummaryLine(fallbackText);

  const instruction =
    typeof record.instruction === 'string' && record.instruction.trim().length > 0
      ? record.instruction.trim().slice(0, 2000)
      : truncateInstruction(fallbackText);

  return { next, status, summary, instruction };
}

function extractLastTrailingJsonObject(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed.endsWith('}')) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = trimmed.length - 1; i >= 0; i--) {
    const ch = trimmed[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '}') {
      depth += 1;
    } else if (ch === '{') {
      depth -= 1;
      if (depth === 0) {
        return trimmed.slice(i);
      }
    }
  }

  return null;
}

export function parseHandoff(
  output: string,
  currentAgent: AgentId,
  roles: PipelineRoles,
): ParsedHandoffResult {
  // 1. Inspect fenced code blocks from last to first.
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  const fencedBlocks: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(output)) !== null) {
    if (match[1]?.trim()) {
      fencedBlocks.push(match[1].trim());
    }
  }

  for (let i = fencedBlocks.length - 1; i >= 0; i--) {
    const candidate = tryParseHandoffObject(fencedBlocks[i], output);
    if (candidate) {
      return { payload: candidate, source: 'json_block' };
    }
  }

  // 2. Fallback: trailing raw JSON object at the end of output.
  const trailing = extractLastTrailingJsonObject(output);
  if (trailing) {
    const candidate = tryParseHandoffObject(trailing, output);
    if (candidate) {
      return { payload: candidate, source: 'json_block' };
    }
  }

  // 3. Rule-based fallback according to current agent's role.
  let next: HandoffTarget;
  let status: HandoffPayload['status'];
  let warning = '응답에서 유효한 JSON 핸드오프 블록을 찾지 못해 기본 역할 규칙으로 다음 담당자를 결정했습니다.';

  if (currentAgent === roles.planner) {
    next = roles.coder;
    status = 'continue';
  } else if (currentAgent === roles.coder) {
    next = roles.reviewer;
    status = 'continue';
  } else if (currentAgent === roles.reviewer) {
    if (/최종\s*승인|APPROVED|LGTM/i.test(output)) {
      next = 'done';
      status = 'done';
    } else if (/수정|반영|버그|이슈|재검수|보완|fix/i.test(output)) {
      next = roles.coder;
      status = 'continue';
    } else {
      next = 'user';
      status = 'needs_user';
      warning = '검수 결과에서 승인/수정 의도를 확실히 판별하지 못해 사용자 확인을 요청합니다.';
    }
  } else {
    next = 'user';
    status = 'needs_user';
  }

  return {
    payload: {
      next,
      status,
      summary: firstSummaryLine(output),
      instruction: truncateInstruction(output),
    },
    source: 'fallback',
    warning,
  };
}
