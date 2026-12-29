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
