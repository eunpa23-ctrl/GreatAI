import type { AgentId, GitDiffSnapshot, Session, SessionMessage } from '@great-ai/shared';

export interface BuildPromptParams {
  session: Session;
  targetAgent: AgentId;
  messages: SessionMessage[];
  instruction: string;
  latestDiff?: GitDiffSnapshot;
}

const MAX_RECENT_MESSAGES = 6;
const MAX_MESSAGE_SNIPPET = 280;
const MAX_DIFF_EXCERPT = 4000;

function getRoleLabel(agent: AgentId, session: Session): string {
  const { planner, coder, reviewer } = session.roles;
  if (agent === planner) return '기획자 (planner)';
  if (agent === coder) return '구현자 (coder)';
  if (agent === reviewer) return '검수자 (reviewer)';
  return '협업 에이전트';
}

function summarizeRecentMessages(messages: SessionMessage[]): string {
  const recent = messages.slice(-MAX_RECENT_MESSAGES);
  if (recent.length === 0) {
    return '(이전 대화 없음)';
  }

  return recent
    .map((msg) => {
      const text = msg.handoff?.summary
        ? msg.handoff.summary
        : msg.content.replace(/\s+/g, ' ').trim();
      const snippet =
        text.length > MAX_MESSAGE_SNIPPET ? `${text.slice(0, MAX_MESSAGE_SNIPPET - 3)}...` : text;
      return `- [${msg.turnIndex}] ${msg.sender} (${msg.roleTag}): ${snippet}`;
    })
    .join('\n');
}

function formatDiffSection(diff?: GitDiffSnapshot): string {
  if (!diff || !diff.isGitRepo || diff.files.length === 0) {
    return '';
  }

  const fileLines = diff.files.map((f) => `- ${f.status}: ${f.path}`).join('\n');
  const excerpt =
    diff.diffText.length > MAX_DIFF_EXCERPT
      ? `${diff.diffText.slice(0, MAX_DIFF_EXCERPT)}\n... (diff 일부 생략)`
      : diff.diffText;

  return [
    '## 최신 Git 변경 내역',
    `요약: ${diff.summary}`,
    fileLines,
    excerpt ? `\`\`\`diff\n${excerpt}\n\`\`\`` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildAgentPrompt(params: BuildPromptParams): string {
  const { session, targetAgent, messages, instruction, latestDiff } = params;
  const roleLabel = getRoleLabel(targetAgent, session);
  const { planner, coder, reviewer } = session.roles;

  const sections = [
    `당신은 GreatAI 3-AI 협업 워크플로우의 **${roleLabel}** (${targetAgent}) 입니다.`,
    `파이프라인 역할: planner=${planner}, coder=${coder}, reviewer=${reviewer}`,
    '',
    '## 원래 목표',
    session.goal,
    `작업 폴더(cwd): ${session.cwd}`,
    '',
    '## 최근 진행 요약',
    summarizeRecentMessages(messages),
  ];

  const diffSection = formatDiffSection(latestDiff);
  if (diffSection) {
    sections.push('', diffSection);
  }

  sections.push(
    '',
    '## 현재 지시사항',
    instruction.trim() || session.goal,
    '',
    '## 필수 핸드오프 출력 규칙',
    '작업 내용을 한국어로 간결하게 작성한 뒤, **응답 맨 마지막**에 반드시 아래 형식의 ```json 코드 블록을 붙이세요.',
    '```json',
    '{',
    '  "next": "codex | agy | claude | user | done",',
    '  "status": "continue | done | needs_user",',
    '  "summary": "이번 단계 결과 한 줄 요약",',
    '  "instruction": "다음 담당자에게 전달할 구체적 지시문"',
    '}',
    '```',
  );

  return sections.join('\n');
}
