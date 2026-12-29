import { describe, expect, it } from 'vitest';
import type { HandoffPayload, RunEvent } from '@great-ai/shared';
import { AgyAdapter } from '../src/adapters/agy.js';
import { ClaudeAdapter } from '../src/adapters/claude.js';
import { CodexAdapter } from '../src/adapters/codex.js';
import { MockAdapter } from '../src/adapters/mock.js';
import { runSubprocess } from '../src/adapters/processRunner.js';

function extractJsonBlock(text: string): HandoffPayload {
  const match = text.match(/```json\s*([\s\S]*?)\s*```/);
  if (!match) {
    throw new Error(`No JSON handoff block found in: ${text}`);
  }
  return JSON.parse(match[1]) as HandoffPayload;
}

describe('MockAdapter', () => {
  it('streams start, stdout, exit events and returns valid handoff JSON', async () => {
    const adapter = new MockAdapter('codex', 5);
    const events: RunEvent[] = [];

    const result = await adapter.run({
      prompt: '유튜브 쇼츠 자동화 스크립트 설계해줘',
      onEvent: (event) => events.push(event),
    });

    expect(result.exitCode).toBe(0);
    expect(result.aborted).toBe(false);
    expect(result.mode).toBe('mock');
    expect(events[0]?.type).toBe('start');
    expect(events.some((e) => e.type === 'stdout')).toBe(true);
    expect(events[events.length - 1]?.type).toBe('exit');

    const handoff = extractJsonBlock(result.stdout);
    expect(handoff.next).toBe('agy');
    expect(handoff.status).toBe('continue');
    expect(handoff.instruction.length).toBeGreaterThan(0);
  });

  it('honors AbortSignal during streaming', async () => {
    const adapter = new MockAdapter('agy', 50);
    const controller = new AbortController();
    const events: RunEvent[] = [];

    const runPromise = adapter.run({
      prompt: '중단 테스트 프롬프트',
      signal: controller.signal,
      onEvent: (event) => {
        events.push(event);
        if (event.type === 'stdout') {
          controller.abort();
        }
      },
    });

    const result = await runPromise;
    expect(result.aborted).toBe(true);
    expect(result.exitCode).toBeNull();
    expect(events.some((e) => e.type === 'stderr')).toBe(true);
    expect(events[events.length - 1]?.type).toBe('exit');
  });
});

describe('runSubprocess', () => {
  it('captures stdout from node subprocess', async () => {
    const events: RunEvent[] = [];
    const result = await runSubprocess({
      agent: 'codex',
      mode: 'cli',
      command: process.execPath,
      args: ['-e', "console.log('ok')"],
      onEvent: (event) => events.push(event),
    });

    expect(result.exitCode).toBe(0);
    expect(result.aborted).toBe(false);
    expect(result.stdout.trim()).toBe('ok');
    expect(events[0]?.type).toBe('start');
    expect(events[events.length - 1]?.type).toBe('exit');
  });

  it('returns non-zero exit code without throwing', async () => {
    const result = await runSubprocess({
      agent: 'claude',
      mode: 'cli',
      command: process.execPath,
      args: ['-e', 'console.error("boom"); process.exit(3);'],
    });

    expect(result.exitCode).toBe(3);
    expect(result.aborted).toBe(false);
    expect(result.stderr).toContain('boom');
  });

  it('aborts subprocess when timeoutMs expires', async () => {
    const result = await runSubprocess({
      agent: 'agy',
      mode: 'cli',
      command: process.execPath,
      args: ['-e', 'setTimeout(() => console.log("late"), 5000);'],
      timeoutMs: 120,
    });

    expect(result.aborted).toBe(true);
    expect(result.stdout).not.toContain('late');
    expect(result.stderr).toContain('제한 시간');
  });

  it('handles non-existent binary cleanly', async () => {
    const result = await runSubprocess({
      agent: 'codex',
      mode: 'cli',
      command: 'great-ai-nonexistent-binary-xyz',
      args: ['--version'],
    });

    expect(result.exitCode).toBeNull();
    expect(result.aborted).toBe(false);
    expect(result.stderr).toContain('찾을 수 없습니다');
  });
});

describe('CLI adapters health check', () => {
  it('reports installed: false cleanly for missing binaries', async () => {
    const missing = 'great-ai-nonexistent-binary-xyz';
    const [codex, claude, agy] = await Promise.all([
      new CodexAdapter(missing).checkHealth(),
      new ClaudeAdapter(missing).checkHealth(),
      new AgyAdapter(missing).checkHealth(),
    ]);

    for (const health of [codex, claude, agy]) {
      expect(health.installed).toBe(false);
      expect(health.command).toBe(missing);
      expect(health.message.length).toBeGreaterThan(0);
    }
  });
});

describe('Phase 4 adapter tuning helpers', () => {
  it('expands home directory prefixes cleanly', async () => {
    const { expandHomePath } = await import('../src/adapters/processRunner.js');
    const { homedir } = await import('node:os');
    const path = await import('node:path');

    expect(expandHomePath('~')).toBe(homedir());
    expect(expandHomePath('~/projects/yt')).toBe(path.join(homedir(), 'projects/yt'));
    expect(expandHomePath('/abs/path')).toBe('/abs/path');
    expect(expandHomePath('')).toBe(process.cwd());
  });

  it('splits extra args safely including quoted values', async () => {
    const { splitExtraArgs } = await import('../src/adapters/processRunner.js');
    expect(splitExtraArgs('--model "gpt-5" -c \'a=b c\'')).toEqual([
      '--model',
      'gpt-5',
      '-c',
      'a=b c',
    ]);
    expect(splitExtraArgs('  ')).toEqual([]);
  });

  it('builds role-aware args for Codex, headless -p for Agy, and text output for Claude', () => {
    const codex = new CodexAdapter('codex', []);
    expect(codex.buildArgs('plan prompt', 'planner')).toEqual([
      'exec',
      '--skip-git-repo-check',
      '-s',
      'read-only',
      'plan prompt',
    ]);
    expect(codex.buildArgs('code prompt', 'coder')).toEqual([
      'exec',
      '--skip-git-repo-check',
      '-s',
      'workspace-write',
      'code prompt',
    ]);

    const codexOverride = new CodexAdapter('codex', ['--sandbox', 'danger-full-access']);
    expect(codexOverride.buildArgs('p', 'planner')).toEqual([
      'exec',
      '--skip-git-repo-check',
      '--sandbox',
      'danger-full-access',
      'p',
    ]);

    const agy = new AgyAdapter('agy', ['--mode', 'fast']);
    expect(agy.buildArgs('build it')).toEqual(['-p', '--mode', 'fast', 'build it']);

    const claude = new ClaudeAdapter('claude', ['--no-session-persistence']);
    expect(claude.buildArgs('review it')).toEqual([
      '-p',
      '--output-format',
      'text',
      '--no-session-persistence',
      'review it',
    ]);

    const claudeOverride = new ClaudeAdapter('claude', ['--output-format=json']);
    expect(claudeOverride.buildArgs('review it')).toEqual([
      '-p',
      '--output-format=json',
      'review it',
    ]);
  });

  it('returns clear error when cwd does not exist', async () => {
    const result = await runSubprocess({
      agent: 'agy',
      mode: 'cli',
      command: process.execPath,
      args: ['-e', 'console.log("hi")'],
      cwd: '/tmp/great-ai-definitely-does-not-exist-987654',
    });

    expect(result.exitCode).toBeNull();
    expect(result.stderr).toContain('작업 폴더를 찾을 수 없습니다');
  });
});
