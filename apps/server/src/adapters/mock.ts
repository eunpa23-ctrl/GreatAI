import type { AgentHealth, AgentId, HandoffPayload, RunResult } from '@great-ai/shared';
import type { AdapterRunOptions, CliAdapter } from './types.js';

const AGENT_LABELS: Record<AgentId, string> = {
  codex: 'Codex CLI',
  agy: 'Antigravity CLI',
  claude: 'Claude Code',
};

function buildMockHandoff(id: AgentId): HandoffPayload {
  if (id === 'codex') {
    return {
      next: 'agy',
      status: 'continue',
      summary: '요청 분석 및 구현 작업 지시서 생성 완료',
      instruction: '명세에 따라 모듈을 구현하고 단위 테스트를 실행한 뒤 결과를 공유하세요.',
    };
  }
  if (id === 'agy') {
    return {
      next: 'claude',
      status: 'continue',
      summary: '모듈 구현 및 테스트 실행 완료',
      instruction: '변경된 코드와 테스트 결과를 검수하고 수정 사항 또는 최종 승인 여부를 판정하세요.',
    };
  }
  return {
    next: 'done',
    status: 'done',
    summary: '검수 완료 및 최종 승인',
    instruction: '모든 요구사항과 테스트 통과를 확인했습니다. 사용자에게 결과를 보고합니다.',
  };
}

function buildMockChunks(id: AgentId, prompt: string): string[] {
  const shortPrompt = prompt.trim().slice(0, 80);
  const handoff = JSON.stringify(buildMockHandoff(id), null, 2);

  if (id === 'codex') {
    return [
      `[Mock Codex] 요청을 분석했습니다: "${shortPrompt}"\n`,
      '1. 작업 범위를 모듈 단위로 분리했습니다.\n',
      '2. Antigravity가 구현할 명세와 검증 기준을 정리했습니다.\n\n',
      `\`\`\`json\n${handoff}\n\`\`\`\n`,
    ];
  }

  if (id === 'agy') {
    return [
      `[Mock Antigravity] 지시사항을 바탕으로 작업을 수행했습니다: "${shortPrompt}"\n`,
      '- 관련 소스 파일을 생성/수정했습니다.\n',
      '- 로컬 테스트 통과를 시뮬레이션했습니다.\n\n',
      `\`\`\`json\n${handoff}\n\`\`\`\n`,
    ];
  }

  return [
    `[Mock Claude Code] 결과물 검수를 진행했습니다: "${shortPrompt}"\n`,
    '- 예외 처리와 요구사항 충족 여부를 확인했습니다.\n',
    '- 테스트 결과가 정상이며 최종 승인합니다.\n\n',
    `\`\`\`json\n${handoff}\n\`\`\`\n`,
  ];
}

function delay(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(false);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(true);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class MockAdapter implements CliAdapter {
  readonly id: AgentId;
  readonly name: string;
  readonly command: string;
  readonly mode = 'mock' as const;
  private readonly chunkDelayMs: number;

  constructor(id: AgentId, chunkDelayMs = 15) {
    this.id = id;
    this.name = `${AGENT_LABELS[id]} (Mock)`;
    this.command = `mock:${id}`;
    this.chunkDelayMs = chunkDelayMs;
  }

  async checkHealth(): Promise<AgentHealth> {
    return {
      id: this.id,
      name: this.name,
      command: this.command,
      installed: true,
      version: 'mock-1.0.0',
      resolvedPath: 'in-memory',
      message: 'Mock 어댑터 준비 완료 (테스트/시연용)',
    };
  }

  async run(options: AdapterRunOptions): Promise<RunResult> {
    const startedAt = Date.now();
    const args = ['--mock-prompt', options.prompt];
    let stdout = '';
    let stderr = '';
    let aborted = false;

    options.onEvent?.({
      type: 'start',
      agent: this.id,
      mode: this.mode,
      command: this.command,
      args,
      timestamp: new Date().toISOString(),
    });

    if (options.signal?.aborted) {
      aborted = true;
      stderr = '실행 시작 전에 Mock 작업이 중단되었습니다.';
      options.onEvent?.({
        type: 'stderr',
        agent: this.id,
        chunk: stderr,
        timestamp: new Date().toISOString(),
      });
    } else {
      const chunks = buildMockChunks(this.id, options.prompt);
      for (const chunk of chunks) {
        const wasAborted = await delay(this.chunkDelayMs, options.signal);
        if (wasAborted || options.signal?.aborted) {
          aborted = true;
          stderr = 'AbortSignal로 인해 Mock 응답 생성을 중단했습니다.';
          options.onEvent?.({
            type: 'stderr',
            agent: this.id,
            chunk: stderr,
            timestamp: new Date().toISOString(),
          });
          break;
        }
        stdout += chunk;
        options.onEvent?.({
          type: 'stdout',
          agent: this.id,
          chunk,
          timestamp: new Date().toISOString(),
        });
      }
    }

    const durationMs = Date.now() - startedAt;
    const exitCode = aborted ? null : 0;

    options.onEvent?.({
      type: 'exit',
      agent: this.id,
      exitCode,
      durationMs,
      aborted,
      timestamp: new Date().toISOString(),
    });

    return {
      agent: this.id,
      mode: this.mode,
      command: this.command,
      args,
      stdout,
      stderr,
      exitCode,
      durationMs,
      aborted,
    };
  }
}
