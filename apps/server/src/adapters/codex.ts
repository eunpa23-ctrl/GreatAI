import type { AgentHealth, AgentRole, RunResult } from '@great-ai/shared';
import {
  getCommandVersion,
  resolveExecutable,
  runSubprocess,
  splitExtraArgs,
} from './processRunner.js';
import type { AdapterRunOptions, CliAdapter } from './types.js';

export class CodexAdapter implements CliAdapter {
  readonly id = 'codex' as const;
  readonly name = 'Codex CLI';
  readonly command: string;
  readonly mode = 'cli' as const;
  private readonly extraArgs: string[];

  constructor(command?: string, extraArgs?: string[]) {
    this.command = command || process.env.GREAT_AI_CODEX_BIN || 'codex';
    this.extraArgs = extraArgs ?? splitExtraArgs(process.env.GREAT_AI_CODEX_EXTRA_ARGS);
  }

  buildArgs(prompt: string, role?: AgentRole): string[] {
    const args = ['exec', '--skip-git-repo-check'];
    const hasSandboxOverride = this.extraArgs.some(
      (arg) => arg === '-s' || arg === '--sandbox' || arg.startsWith('--sandbox='),
    );
    if (!hasSandboxOverride) {
      const sandbox = role === 'coder' ? 'workspace-write' : 'read-only';
      args.push('-s', sandbox);
    }
    args.push(...this.extraArgs, prompt);
    return args;
  }

  async checkHealth(): Promise<AgentHealth> {
    const resolvedPath = await resolveExecutable(this.command);
    if (!resolvedPath) {
      return {
        id: this.id,
        name: this.name,
        command: this.command,
        installed: false,
        message: `'${this.command}' 명령어를 찾을 수 없습니다. Codex CLI 설치 및 ChatGPT 구독 로그인 상태를 확인하세요. (호출 방식: codex exec)`,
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
      message: '사용 가능 (로컬 CLI 구독 연동 · codex exec 비대화형 모드)',
    };
  }

  async run(options: AdapterRunOptions): Promise<RunResult> {
    const args = this.buildArgs(options.prompt, options.role);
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
