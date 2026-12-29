import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Session, SessionDetail } from '@great-ai/shared';
import { buildServer } from '../src/app.js';

describe('Sessions REST API', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  it('creates, lists, retrieves, updates settings, approves, and intervenes on a session', async () => {
    app = await buildServer({ dbPath: ':memory:' });

    // Create in step mode with autoStart=false for deterministic assertions.
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      payload: {
        goal: '유튜브 썸네일 자동 생성기',
        adapterMode: 'mock',
        executionMode: 'step',
        autoStart: false,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json<SessionDetail>();
    const sessionId = created.session.id;
    expect(created.session.status).toBe('idle');
    expect(created.messages).toHaveLength(1);

    // List sessions
    const listRes = await app.inject({ method: 'GET', url: '/api/sessions' });
    expect(listRes.statusCode).toBe(200);
    const list = listRes.json<Session[]>();
    expect(list.some((s) => s.id === sessionId)).toBe(true);

    // Update settings
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/sessions/${sessionId}/settings`,
      payload: { maxLoops: 8, executionMode: 'step' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json<Session>().maxLoops).toBe(8);

    // Approve before anything is pending returns 400
    const badApprove = await app.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/approve`,
    });
    expect(badApprove.statusCode).toBe(400);

    // Start first turn (codex) and wait briefly for step approval gate
    const startRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/start`,
    });
    expect(startRes.statusCode).toBe(202);

    let detail: SessionDetail | undefined;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 25));
      const getRes = await app.inject({ method: 'GET', url: `/api/sessions/${sessionId}` });
      detail = getRes.json<SessionDetail>();
      if (detail.session.status === 'waiting_approval') break;
    }
    expect(detail?.session.status).toBe('waiting_approval');
    expect(detail?.session.pendingHandoff?.to).toBe('agy');

    // Approve handoff to run agy
    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/approve`,
    });
    expect(approveRes.statusCode).toBe(202);

    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 25));
      const getRes = await app.inject({ method: 'GET', url: `/api/sessions/${sessionId}` });
      detail = getRes.json<SessionDetail>();
      if (detail.session.status === 'waiting_approval' && detail.session.loopCount === 2) break;
    }
    expect(detail?.session.loopCount).toBe(2);

    // Intervene without auto-resume
    const interveneRes = await app.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/intervene`,
      payload: { content: '폰트 크기 조정해줘', target: 'agy', resume: false },
    });
    expect(interveneRes.statusCode).toBe(200);
    const intervened = interveneRes.json<SessionDetail>();
    expect(intervened.session.pendingHandoff?.to).toBe('agy');
    expect(intervened.messages[intervened.messages.length - 1]?.content).toBe('폰트 크기 조정해줘');
  });

  it('returns 400 on invalid inputs and 404 on missing session IDs', async () => {
    app = await buildServer({ dbPath: ':memory:' });

    const badCreate = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      payload: { goal: '   ' },
    });
    expect(badCreate.statusCode).toBe(400);

    const missingGet = await app.inject({
      method: 'GET',
      url: '/api/sessions/does-not-exist',
    });
    expect(missingGet.statusCode).toBe(404);

    const missingStart = await app.inject({
      method: 'POST',
      url: '/api/sessions/does-not-exist/start',
    });
    expect(missingStart.statusCode).toBe(404);

    const missingPause = await app.inject({
      method: 'POST',
      url: '/api/sessions/does-not-exist/pause',
    });
    expect(missingPause.statusCode).toBe(404);
  });
});
