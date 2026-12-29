import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { AdapterMode, AgentId, RunEvent, RunResult } from '@great-ai/shared';

export interface SubprocessParams {
  agent: AgentId;
  mode: AdapterMode;
  command: string;
  args: string[];
  cwd?: string;
  onEvent?: (event: RunEvent) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const DEFAULT_KILL_GRACE_MS = 1500;

export function expandHomePath(inputPath?: string): string {
  const trimmed = inputPath?.trim();
  if (!trimmed) {
    return process.cwd();
  }
  if (trimmed === '~') {
    return homedir();
  }
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(homedir(), trimmed.slice(2));
  }
  return trimmed;
}

export function splitExtraArgs(raw?: string): string[] {
  const trimmed = raw?.trim();
  if (!trimmed) return [];

  const result: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaping = false;

  for (const ch of trimmed) {
    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }

    if (ch === '\\' && quote !== "'") {
      escaping = true;
      continue;
    }

    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (/\s/.test(ch)) {
      if (current.length > 0) {
        result.push(current);
        current = '';
      }
      continue;
    }

    current += ch;
  }

  if (current.length > 0) {
    result.push(current);
  }

  return result;
}

function shouldUseShellOnWindows(command: string): boolean {
  if (process.platform !== 'win32') return false;
  const lower = command.toLowerCase();
  return lower.endsWith('.cmd') || lower.endsWith('.bat') || !path.extname(lower);
}

export async function resolveExecutable(command: string): Promise<string | null> {
  const finder = process.platform === 'win32' ? 'where' : 'which';

  return new Promise((resolve) => {
    let stdout = '';
    let settled = false;

    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    let child;
    try {
      child = spawn(finder, [command], {
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      finish(null);
      return;
    }

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(null);
    }, 3000);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });

    child.on('error', () => {
      clearTimeout(timer);
      finish(null);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        finish(null);
        return;
      }
      const firstLine = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0);
      finish(firstLine ?? null);
    });
  });
}

export async function getCommandVersion(
  command: string,
  args: string[] = ['--version'],
): Promise<string | undefined> {
  return new Promise((resolve) => {
    let output = '';
    let settled = false;

    const finish = (value: string | undefined) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    let child;
    try {
      child = spawn(command, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: shouldUseShellOnWindows(command),
      });
    } catch {
      finish(undefined);
      return;
    }

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(undefined);
    }, 3000);

    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });

    child.on('error', () => {
      clearTimeout(timer);
      finish(undefined);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && output.trim().length === 0) {
        finish(undefined);
        return;
      }
      const firstLine = output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0);
      finish(firstLine);
    });
  });
}

export async function runSubprocess(params: SubprocessParams): Promise<RunResult> {
  const { agent, mode, command, args, cwd, onEvent, signal, timeoutMs } = params;
  const startedAt = Date.now();
  const resolvedCwd = expandHomePath(cwd);

  const emit = (event: RunEvent) => {
    onEvent?.(event);
  };

  emit({
    type: 'start',
    agent,
    mode,
    command,
    args,
    timestamp: new Date().toISOString(),
  });

  if (signal?.aborted) {
    const durationMs = Date.now() - startedAt;
    const stderr = '실행 시작 전에 작업이 중단되었습니다.';
    emit({
      type: 'stderr',
      agent,
      chunk: stderr,
      timestamp: new Date().toISOString(),
    });
    emit({
      type: 'exit',
      agent,
      exitCode: null,
      durationMs,
      aborted: true,
      timestamp: new Date().toISOString(),
    });
    return {
      agent,
      mode,
      command,
      args,
      stdout: '',
      stderr,
      exitCode: null,
      durationMs,
      aborted: true,
    };
  }

  if (!existsSync(resolvedCwd)) {
    const durationMs = Date.now() - startedAt;
    const stderr = `작업 폴더를 찾을 수 없습니다: '${resolvedCwd}'. 폴더를 먼저 생성하거나 존재하는 경로를 선택하세요.`;
    emit({
      type: 'stderr',
      agent,
      chunk: stderr,
      timestamp: new Date().toISOString(),
    });
    emit({
      type: 'exit',
      agent,
      exitCode: null,
      durationMs,
      aborted: false,
      timestamp: new Date().toISOString(),
    });
    return {
      agent,
      mode,
      command,
      args,
      stdout: '',
      stderr,
      exitCode: null,
      durationMs,
      aborted: false,
    };
  }

  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let aborted = false;
    let settled = false;
    let killEscalationTimer: NodeJS.Timeout | undefined;
    let timeoutTimer: NodeJS.Timeout | undefined;

    let child;
    try {
      child = spawn(command, args, {
        cwd: resolvedCwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: shouldUseShellOnWindows(command),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const durationMs = Date.now() - startedAt;
      emit({
        type: 'stderr',
        agent,
        chunk: message,
        timestamp: new Date().toISOString(),
      });
      emit({
        type: 'exit',
        agent,
        exitCode: null,
        durationMs,
        aborted: false,
        timestamp: new Date().toISOString(),
      });
      resolve({
        agent,
        mode,
        command,
        args,
        stdout: '',
        stderr: message,
        exitCode: null,
        durationMs,
        aborted: false,
      });
      return;
    }

    const cleanup = () => {
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = undefined;
      }
      if (killEscalationTimer) {
        clearTimeout(killEscalationTimer);
        killEscalationTimer = undefined;
      }
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      const durationMs = Date.now() - startedAt;
      emit({
        type: 'exit',
        agent,
        exitCode,
        durationMs,
        aborted,
        timestamp: new Date().toISOString(),
      });
      resolve({
        agent,
        mode,
        command,
        args,
        stdout,
        stderr,
        exitCode,
        durationMs,
        aborted,
      });
    };

    const terminateChild = (reason: string) => {
      if (settled || aborted) return;
      aborted = true;
      stderr += (stderr.length > 0 ? '\n' : '') + reason;
      emit({
        type: 'stderr',
        agent,
        chunk: reason,
        timestamp: new Date().toISOString(),
      });

      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore if already exited.
      }

      killEscalationTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore if already exited.
        }
      }, DEFAULT_KILL_GRACE_MS);
    };

    const onAbort = () => {
      terminateChild('AbortSignal로 인해 프로세스를 종료했습니다.');
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    if (typeof timeoutMs === 'number' && timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        terminateChild(`제한 시간(${timeoutMs}ms)을 초과하여 프로세스를 종료했습니다.`);
      }, timeoutMs);
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stdout += text;
      emit({
        type: 'stdout',
        agent,
        chunk: text,
        timestamp: new Date().toISOString(),
      });
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderr += text;
      emit({
        type: 'stderr',
        agent,
        chunk: text,
        timestamp: new Date().toISOString(),
      });
    });

    child.on('error', (err) => {
      const message =
        (err as NodeJS.ErrnoException).code === 'ENOENT'
          ? `실행 파일 '${command}'을(를) 찾을 수 없습니다.`
          : `프로세스 실행 오류: ${err.message}`;
      stderr += (stderr.length > 0 ? '\n' : '') + message;
      emit({
        type: 'stderr',
        agent,
        chunk: message,
        timestamp: new Date().toISOString(),
      });
      finish(null);
    });

    child.on('close', (code) => {
      finish(code);
    });
  });
}
