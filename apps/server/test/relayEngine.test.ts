import { afterEach, describe, expect, it } from 'vitest';
import type { AgentId, SessionStreamEvent } from '@great-ai/shared';
import { MockAdapter } from '../src/adapters/mock.js';
import { RelayEngine } from '../src/engine/relayEngine.js';
import { SessionStore } from '../src/store/sessionStore.js';

function createTestEngine(chunkDelayMs = 5) {
  const store = new SessionStore(':memory:');
  const engine = new RelayEngine({
    store,
    adapterFactory: () => ({
      codex: new MockAdapter('codex', chunkDelayMs),
      agy: new MockAdapter('agy', chunkDelayMs),
      claude: new MockAdapter('claude', chunkDelayMs),
    }),
    diffCollector: async (cwd) => ({
      capturedAt: new Date().toISOString(),
      cwd,
      isGitRepo: true,
      files: [{ path: 'shorts_maker.py', status: 'modified' }],
      diffText: '+def cut_silence(): pass',
      summary: '변경 파일 1개 (+1 -0)',
    }),
  });
  return { store, engine };
}

describe('RelayEngine', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()!();
    }
  });

  it('completes full 5-step auto-toss loop with MockAdapter and persists all messages', async () => {
    const { store, engine } = createTestEngine(2);
    cleanups.push(() => {
      engine.shutdown();
      store.close();
    });

    const events: SessionStreamEvent[] = [];
    const created = engine.createSession({
      goal: '유튜브 쇼츠 자동 컷편집기 만들어줘',
      adapterMode: 'mock',
      executionMode: 'auto',
      autoStart: false,
    });

    const unsub = engine.subscribe(created.session.id, (ev) => events.push(ev));
    cleanups.push(unsub);

    await engine.start(created.session.id);
    const done = await engine.waitForIdle(created.session.id, 10000);

    expect(done.session.status).toBe('completed');
    expect(done.session.loopCount).toBe(5);
    expect(done.messages).toHaveLength(6);
    expect(done.messages.map((m) => m.sender)).toEqual([
      'user',
      'codex',
      'agy',
      'claude',
      'agy',
      'claude',
    ]);
    expect(done.messages.map((m) => m.roleTag)).toEqual([
      '사용자 지시',
      '기획 지시',
      '구현 결과',
      '검수 피드백',
      '구현 결과',
      '최종 승인',
    ]);
    expect(done.latestDiff?.summary).toBe('변경 파일 1개 (+1 -0)');
    expect(events.some((e) => e.type === 'diff_updated')).toBe(true);

    // Reload from store directly to confirm SQLite persistence consistency.
    const reloaded = store.getSessionDetail(created.session.id)!;
    expect(reloaded.session.status).toBe('completed');
    expect(reloaded.messages).toHaveLength(6);
  });

  it('pauses at waiting_approval in step mode and advances on approveHandoff', async () => {
    const { store, engine } = createTestEngine(2);
    cleanups.push(() => {
      engine.shutdown();
      store.close();
    });

    const created = engine.createSession({
      goal: '단계별 승인 테스트',
      adapterMode: 'mock',
      executionMode: 'step',
      autoStart: true,
    });

    const step1 = await engine.waitForIdle(created.session.id);
    expect(step1.session.status).toBe('waiting_approval');
    expect(step1.session.loopCount).toBe(1);
    expect(step1.session.pendingHandoff?.reason).toBe('step_approval');
    expect(step1.session.pendingHandoff?.to).toBe('agy');

    await engine.approveHandoff(created.session.id);
    const step2 = await engine.waitForIdle(created.session.id);
    expect(step2.session.status).toBe('waiting_approval');
    expect(step2.session.loopCount).toBe(2);
    expect(step2.session.pendingHandoff?.to).toBe('claude');
  });

  it('stops when maxLoops is reached and resumes after approveHandoff', async () => {
    const { store, engine } = createTestEngine(2);
    cleanups.push(() => {
      engine.shutdown();
      store.close();
    });

    const created = engine.createSession({
      goal: '루프 제한 테스트',
      adapterMode: 'mock',
      executionMode: 'auto',
      maxLoops: 2,
      autoStart: true,
    });

    const halted = await engine.waitForIdle(created.session.id);
    expect(halted.session.status).toBe('waiting_approval');
    expect(halted.session.loopCount).toBe(2);
    expect(halted.session.pendingHandoff?.reason).toBe('max_loops_reached');

    await engine.approveHandoff(created.session.id);
    const finished = await engine.waitForIdle(created.session.id);
    expect(finished.session.status).toBe('completed');
    expect(finished.session.maxLoops).toBe(7);
    expect(finished.session.loopCount).toBe(5);
  });

  it('supports pause mid-run and user intervene routing', async () => {
    const { store, engine } = createTestEngine(60);
    cleanups.push(() => {
      engine.shutdown();
      store.close();
    });

    const created = engine.createSession({
      goal: '중지 및 개입 테스트',
      adapterMode: 'mock',
      executionMode: 'auto',
      autoStart: true,
    });

    // Give the first mock adapter a moment to start streaming.
    await new Promise((resolve) => setTimeout(resolve, 25));
    const paused = engine.pause(created.session.id);
    expect(paused.status).toBe('paused');

    const idleAfterPause = await engine.waitForIdle(created.session.id);
    expect(idleAfterPause.session.status).toBe('paused');

    // User intervenes targeting claude directly without auto-resume.
    const intervened = await engine.intervene(created.session.id, {
      content: '이 부분 검수 먼저 해줘',
      target: 'claude' as AgentId,
      resume: false,
    });
    expect(intervened.session.status).toBe('waiting_approval');
    expect(intervened.session.pendingHandoff?.to).toBe('claude');
    expect(intervened.messages[intervened.messages.length - 1]?.sender).toBe('user');
  });
});
