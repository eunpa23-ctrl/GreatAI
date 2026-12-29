import type { AgentHealth, RunResult } from '@great-ai/shared';
import { getCommandVersion, resolveExecutable, runSubprocess } from './processRunner.js';
import type { AdapterRunOptions, CliAdapter } from './types.js';

function parsePrefixArgs(): string[] {
  const raw = process.env.GREAT_AI_AGY_PREFIX_ARGS?.trim();
  if (!raw) return [];
  return raw.split(/\s+/).filter(Boolean);
}

export class AgyAdapter implements CliAdapter {
  readonly id = 'agy' as const;
  readonly name = 'Antigravity CLI';
  readonly command: string;
  readonly mode = 'cli' as const;
  private readonly prefixArgs: string[];

  constructor(command?: string, prefixArgs?: string[]) {
    this.command = command || process.env.GREAT_AI_AGY_BIN || 'agy';
    this.prefixArgs = prefixArgs ?? parsePrefixArgs();
  }

  async checkHealth(): Promise<AgentHealth> {
    const resolvedPath = await resolveExecutable(this.command);
    if (!resolvedPath) {
      return {
        id: this.id,
        name: this.name,
        command: this.command,
        installed: false,
        message: `'${this.command}' 명령어를 찾을 수 없습니다. Antigravity CLI 설치 및 Google 계정 로그인 상태를 확인하세요.`,
      };
    }
    const version = await getCommandVersion(this.command);
    return {
      id: this.id,
      name: this.name,
      command: this.command,
      installed: true,
      version,
      resolvedPath,
      message: '사용 가능 (로컬 CLI 구독 연동)',
    };
  }

  async run(options: AdapterRunOptions): Promise<RunResult> {
    const args = [...this.prefixArgs, options.prompt];
    return runSubprocess({
      agent: this.id,
      mode: this.mode,
      command: this.command,
      args,
      cwd: options.cwd,
      onEvent: options.onEvent,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
  }
}
