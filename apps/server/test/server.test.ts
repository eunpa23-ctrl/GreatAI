import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { DoctorReport, RunResult } from '@great-ai/shared';
import { buildServer } from '../src/app.js';

describe('GreatAI server routes', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  it('GET /api/health returns service status', async () => {
    app = await buildServer({ dbPath: ':memory:' });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, service: 'great-ai-server' });
  });

  it('GET /api/doctor?mode=mock reports all agents ready', async () => {
    app = await buildServer({ dbPath: ':memory:' });
    const res = await app.inject({ method: 'GET', url: '/api/doctor?mode=mock' });
    expect(res.statusCode).toBe(200);
    const body = res.json<DoctorReport>();
    expect(body.mode).toBe('mock');
    expect(body.allReady).toBe(true);
    expect(body.agents.map((a) => a.id)).toEqual(['codex', 'agy', 'claude']);
  });

  it('GET /api/doctor?mode=cli returns structured health report', async () => {
    app = await buildServer({ dbPath: ':memory:' });
    const res = await app.inject({ method: 'GET', url: '/api/doctor?mode=cli' });
    expect(res.statusCode).toBe(200);
    const body = res.json<DoctorReport>();
    expect(body.mode).toBe('cli');
    expect(body.agents).toHaveLength(3);
    expect(typeof body.allReady).toBe('boolean');
  });

  it('POST /api/adapters/run executes mock adapter', async () => {
    app = await buildServer({ dbPath: ':memory:' });
    const res = await app.inject({
      method: 'POST',
      url: '/api/adapters/run',
      payload: {
        agent: 'codex',
        prompt: '테스트 지시서 작성',
        mode: 'mock',
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<RunResult>();
    expect(body.agent).toBe('codex');
    expect(body.mode).toBe('mock');
    expect(body.exitCode).toBe(0);
    expect(body.stdout).toContain('Mock Codex');
  });

  it('POST /api/adapters/run returns 400 on invalid input', async () => {
    app = await buildServer({ dbPath: ':memory:' });

    const invalidAgent = await app.inject({
      method: 'POST',
      url: '/api/adapters/run',
      payload: { agent: 'unknown', prompt: 'hello' },
    });
    expect(invalidAgent.statusCode).toBe(400);

    const emptyPrompt = await app.inject({
      method: 'POST',
      url: '/api/adapters/run',
      payload: { agent: 'codex', prompt: '   ' },
    });
    expect(emptyPrompt.statusCode).toBe(400);
  });

  it('GET /api/presets returns 4 Korean workflow presets', async () => {
    app = await buildServer({ dbPath: ':memory:' });
    const res = await app.inject({ method: 'GET', url: '/api/presets' });
    expect(res.statusCode).toBe(200);
    const presets = res.json<Array<{ id: string; title: string }>>();
    expect(presets).toHaveLength(4);
    expect(presets.map((p) => p.id)).toEqual([
      'youtube-shorts',
      'youtube-highlight',
      'youtube-content-kit',
      'general-vibe-coding',
    ]);
  });
});
