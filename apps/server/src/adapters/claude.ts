import type { AgentHealth, RunResult } from '@great-ai/shared';
import {
  getCommandVersion,
  resolveExecutable,
  runSubprocess,
  splitExtraArgs,
} from './processRunner.js';
import type { AdapterRunOptions, CliAdapter } from './types.js';

export class ClaudeAdapter implements CliAdapter {
  readonly id = 'claude' as const;
  readonly name = 'Claude Code';
  readonly command: string;
  readonly mode = 'cli' as const;
  private readonly extraArgs: string[];

  constructor(command?: string, extraArgs?: string[]) {
    this.command = command || process.env.GREAT_AI_CLAUDE_BIN || 'claude';
    this.extraArgs = extraArgs ?? splitExtraArgs(process.env.GREAT_AI_CLAUDE_EXTRA_ARGS);
  }

  buildArgs(prompt: string): string[] {
    const args = ['-p'];
    const hasFormatOverride = this.extraArgs.some(
      (arg) => arg === '--output-format' || arg.startsWith('--output-format='),
    );
    if (!hasFormatOverride) {
      args.push('--output-format', 'text');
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
        message: `'${this.command}' 명령어를 찾을 수 없습니다. Claude Code CLI 설치 및 Claude 구독 로그인 상태를 확인하세요. (호출 방식: claude -p)`,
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
      message: '사용 가능 (로컬 CLI 구독 연동 · claude -p 비대화형 모드)',
    };
  }

  async run(options: AdapterRunOptions): Promise<RunResult> {
    const args = this.buildArgs(options.prompt);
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
