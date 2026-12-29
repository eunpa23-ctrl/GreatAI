import path from 'node:path';
import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  WORKFLOW_PRESETS,
  type AdapterMode,
  type AgentId,
  type CreateSessionRequest,
  type PipelineRoles,
  type RunRequest,
  type SessionMode,
  type UpdateSessionSettingsRequest,
  type UserInterventionRequest,
} from '@great-ai/shared';
import { createAdapterRegistry, runDoctor } from './adapters/registry.js';
import { RelayEngine } from './engine/relayEngine.js';
import { SessionStore } from './store/sessionStore.js';

const VALID_AGENTS = new Set<AgentId>(['codex', 'agy', 'claude']);

export interface BuildServerOptions {
  dbPath?: string;
  engine?: RelayEngine;
}

function parseMode(raw: unknown): AdapterMode {
  return raw === 'mock' ? 'mock' : 'cli';
}

function isValidAgent(value: unknown): value is AgentId {
  return typeof value === 'string' && VALID_AGENTS.has(value as AgentId);
}

function validateRoles(raw: unknown): { ok: true; data: Partial<PipelineRoles> } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, data: {} };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'roles 값은 객체여야 합니다.' };
  }
  const obj = raw as Record<string, unknown>;
  const data: Partial<PipelineRoles> = {};
  for (const key of ['planner', 'coder', 'reviewer'] as const) {
    if (obj[key] !== undefined) {
      if (!isValidAgent(obj[key])) {
        return { ok: false, error: `roles.${key} 값은 'codex', 'agy', 'claude' 중 하나여야 합니다.` };
      }
      data[key] = obj[key];
    }
  }
  return { ok: true, data };
}

function validateRunBody(body: unknown):
  | { ok: true; data: Required<Pick<RunRequest, 'agent' | 'prompt'>> & Omit<RunRequest, 'agent' | 'prompt'> }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: '요청 본문이 올바른 JSON 객체여야 합니다.' };
  }

  const candidate = body as Record<string, unknown>;
  const agent = candidate.agent;
  const prompt = candidate.prompt;

  if (!isValidAgent(agent)) {
    return { ok: false, error: "agent 값은 'codex', 'agy', 'claude' 중 하나여야 합니다." };
  }

  if (typeof prompt !== 'string' || prompt.trim().length === 0) {
    return { ok: false, error: 'prompt 값은 비어 있을 수 없습니다.' };
  }

  if (candidate.mode !== undefined && candidate.mode !== 'cli' && candidate.mode !== 'mock') {
    return { ok: false, error: "mode 값은 'cli' 또는 'mock'이어야 합니다." };
  }

  if (candidate.cwd !== undefined && typeof candidate.cwd !== 'string') {
    return { ok: false, error: 'cwd 값은 문자열이어야 합니다.' };
  }

  if (
    candidate.timeoutMs !== undefined &&
    (typeof candidate.timeoutMs !== 'number' || !Number.isFinite(candidate.timeoutMs) || candidate.timeoutMs <= 0)
  ) {
    return { ok: false, error: 'timeoutMs 값은 양의 숫자여야 합니다.' };
  }

  return {
    ok: true,
    data: {
      agent,
      prompt,
      mode: candidate.mode as AdapterMode | undefined,
      cwd: candidate.cwd as string | undefined,
      timeoutMs: candidate.timeoutMs as number | undefined,
    },
  };
}

function validateCreateSessionBody(
  body: unknown,
): { ok: true; data: CreateSessionRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: '요청 본문이 올바른 JSON 객체여야 합니다.' };
  }
  const c = body as Record<string, unknown>;
  if (typeof c.goal !== 'string' || c.goal.trim().length === 0) {
    return { ok: false, error: 'goal 값은 비어 있을 수 없습니다.' };
  }
  if (c.title !== undefined && typeof c.title !== 'string') {
    return { ok: false, error: 'title 값은 문자열이어야 합니다.' };
  }
  if (c.cwd !== undefined && typeof c.cwd !== 'string') {
    return { ok: false, error: 'cwd 값은 문자열이어야 합니다.' };
  }
  if (c.adapterMode !== undefined && c.adapterMode !== 'cli' && c.adapterMode !== 'mock') {
    return { ok: false, error: "adapterMode 값은 'cli' 또는 'mock'이어야 합니다." };
  }
  if (c.executionMode !== undefined && c.executionMode !== 'auto' && c.executionMode !== 'step') {
    return { ok: false, error: "executionMode 값은 'auto' 또는 'step'이어야 합니다." };
  }
  if (
    c.maxLoops !== undefined &&
    (typeof c.maxLoops !== 'number' || !Number.isFinite(c.maxLoops) || c.maxLoops < 1)
  ) {
    return { ok: false, error: 'maxLoops 값은 1 이상의 숫자여야 합니다.' };
  }
  if (c.autoStart !== undefined && typeof c.autoStart !== 'boolean') {
    return { ok: false, error: 'autoStart 값은 불리언이어야 합니다.' };
  }
  const rolesCheck = validateRoles(c.roles);
  if (!rolesCheck.ok) {
    return rolesCheck;
  }

  return {
    ok: true,
    data: {
      title: c.title as string | undefined,
      goal: c.goal,
      cwd: c.cwd as string | undefined,
      adapterMode: c.adapterMode as AdapterMode | undefined,
      executionMode: c.executionMode as SessionMode | undefined,
      roles: rolesCheck.data,
      maxLoops: c.maxLoops as number | undefined,
      autoStart: c.autoStart as boolean | undefined,
    },
  };
}

function validateSettingsBody(
  body: unknown,
): { ok: true; data: UpdateSessionSettingsRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: '요청 본문이 올바른 JSON 객체여야 합니다.' };
  }
  const c = body as Record<string, unknown>;
  if (c.executionMode !== undefined && c.executionMode !== 'auto' && c.executionMode !== 'step') {
    return { ok: false, error: "executionMode 값은 'auto' 또는 'step'이어야 합니다." };
  }
  if (
    c.maxLoops !== undefined &&
    (typeof c.maxLoops !== 'number' || !Number.isFinite(c.maxLoops) || c.maxLoops < 1)
  ) {
    return { ok: false, error: 'maxLoops 값은 1 이상의 숫자여야 합니다.' };
  }
  const rolesCheck = validateRoles(c.roles);
  if (!rolesCheck.ok) {
    return rolesCheck;
  }

  return {
    ok: true,
    data: {
      executionMode: c.executionMode as SessionMode | undefined,
      maxLoops: c.maxLoops as number | undefined,
      roles: c.roles !== undefined ? rolesCheck.data : undefined,
    },
  };
}

function validateInterveneBody(
  body: unknown,
): { ok: true; data: UserInterventionRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: '요청 본문이 올바른 JSON 객체여야 합니다.' };
  }
  const c = body as Record<string, unknown>;
  if (typeof c.content !== 'string' || c.content.trim().length === 0) {
    return { ok: false, error: 'content 값은 비어 있을 수 없습니다.' };
  }
  if (c.target !== undefined && c.target !== 'auto' && !isValidAgent(c.target)) {
    return { ok: false, error: "target 값은 'auto', 'codex', 'agy', 'claude' 중 하나여야 합니다." };
  }
  if (c.resume !== undefined && typeof c.resume !== 'boolean') {
    return { ok: false, error: 'resume 값은 불리언이어야 합니다.' };
  }

  return {
    ok: true,
    data: {
      content: c.content,
      target: c.target as AgentId | 'auto' | undefined,
      resume: c.resume as boolean | undefined,
    },
  };
}

export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });

  const dbPath =
    options.dbPath ??
    process.env.GREAT_AI_DB_PATH ??
    path.join(process.cwd(), '.great-ai', 'great-ai.db');
  const ownStore = options.engine ? undefined : new SessionStore(dbPath);
  const engine = options.engine ?? new RelayEngine({ store: ownStore! });

  app.addHook('onClose', async () => {
    engine.shutdown();
    ownStore?.close();
  });

  // Phase 1 routes
  app.get('/api/health', async () => {
    return { ok: true, service: 'great-ai-server' };
  });

  app.get('/api/doctor', async (request) => {
    const query = request.query as { mode?: unknown };
    const mode = parseMode(query?.mode);
    return runDoctor(mode);
  });

  app.get('/api/presets', async () => {
    return WORKFLOW_PRESETS;
  });

  app.post('/api/adapters/run', async (request, reply) => {
    const validated = validateRunBody(request.body);
    if (!validated.ok) {
      return reply.code(400).send({ ok: false, error: validated.error });
    }

    const { agent, prompt, cwd, mode = 'cli', timeoutMs } = validated.data;
    const registry = createAdapterRegistry(mode);
    const adapter = registry[agent];

    const result = await adapter.run({ prompt, cwd, timeoutMs });
    return reply.send(result);
  });

  app.post('/api/adapters/stream', async (request, reply) => {
    const validated = validateRunBody(request.body);
    if (!validated.ok) {
      return reply.code(400).send({ ok: false, error: validated.error });
    }

    const { agent, prompt, cwd, mode = 'cli', timeoutMs } = validated.data;
    const registry = createAdapterRegistry(mode);
    const adapter = registry[agent];

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const controller = new AbortController();
    const onClose = () => {
      if (!controller.signal.aborted) {
        controller.abort();
      }
    };
    request.raw.on('close', onClose);

    try {
      await adapter.run({
        prompt,
        cwd,
        timeoutMs,
        signal: controller.signal,
        onEvent: (event) => {
          if (!reply.raw.writableEnded) {
            reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
          }
        },
      });
    } finally {
      request.raw.off('close', onClose);
      if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    }
  });

  // Phase 2 orchestration routes
  app.get('/api/sessions', async () => {
    return engine.listSessions();
  });

  app.post('/api/sessions', async (request, reply) => {
    const validated = validateCreateSessionBody(request.body);
    if (!validated.ok) {
      return reply.code(400).send({ ok: false, error: validated.error });
    }

    const detail = engine.createSession(validated.data);
    return reply.code(201).send(detail);
  });

  app.get('/api/sessions/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const detail = engine.getSessionDetail(id);
    if (!detail) {
      return reply.code(404).send({ ok: false, error: `세션을 찾을 수 없습니다: ${id}` });
    }
    return reply.send(detail);
  });

  app.post('/api/sessions/:id/start', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!engine.getSessionDetail(id)) {
      return reply.code(404).send({ ok: false, error: `세션을 찾을 수 없습니다: ${id}` });
    }
    const session = await engine.start(id);
    return reply.code(202).send(session);
  });

  app.post('/api/sessions/:id/approve', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!engine.getSessionDetail(id)) {
      return reply.code(404).send({ ok: false, error: `세션을 찾을 수 없습니다: ${id}` });
    }

    let opts: { target?: AgentId; instruction?: string } | undefined;
    if (request.body && typeof request.body === 'object') {
      const b = request.body as Record<string, unknown>;
      if (b.target !== undefined && !isValidAgent(b.target)) {
        return reply.code(400).send({ ok: false, error: "target 값은 'codex', 'agy', 'claude' 중 하나여야 합니다." });
      }
      if (b.instruction !== undefined && typeof b.instruction !== 'string') {
        return reply.code(400).send({ ok: false, error: 'instruction 값은 문자열이어야 합니다.' });
      }
      opts = {
        target: b.target as AgentId | undefined,
        instruction: b.instruction as string | undefined,
      };
    }

    try {
      const session = await engine.approveHandoff(id, opts);
      return reply.code(202).send(session);
    } catch (err) {
      return reply.code(400).send({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/sessions/:id/pause', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!engine.getSessionDetail(id)) {
      return reply.code(404).send({ ok: false, error: `세션을 찾을 수 없습니다: ${id}` });
    }
    const session = engine.pause(id);
    return reply.send(session);
  });

  app.patch('/api/sessions/:id/settings', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!engine.getSessionDetail(id)) {
      return reply.code(404).send({ ok: false, error: `세션을 찾을 수 없습니다: ${id}` });
    }
    const validated = validateSettingsBody(request.body);
    if (!validated.ok) {
      return reply.code(400).send({ ok: false, error: validated.error });
    }
    const session = engine.updateSettings(id, validated.data);
    return reply.send(session);
  });

  app.post('/api/sessions/:id/intervene', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!engine.getSessionDetail(id)) {
      return reply.code(404).send({ ok: false, error: `세션을 찾을 수 없습니다: ${id}` });
    }
    const validated = validateInterveneBody(request.body);
    if (!validated.ok) {
      return reply.code(400).send({ ok: false, error: validated.error });
    }
    const detail = await engine.intervene(id, validated.data);
    return reply.send(detail);
  });

  app.get('/api/sessions/:id/stream', async (request, reply) => {
    const { id } = request.params as { id: string };
    const detail = engine.getSessionDetail(id);
    if (!detail) {
      return reply.code(404).send({ ok: false, error: `세션을 찾을 수 없습니다: ${id}` });
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const writeEvent = (event: unknown) => {
      if (!reply.raw.writableEnded) {
        reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    };

    writeEvent({ type: 'session_snapshot', detail });

    const unsubscribe = engine.subscribe(id, (event) => {
      writeEvent(event);
    });

    const onClose = () => {
      unsubscribe();
      if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    };

    request.raw.on('close', onClose);
  });

  return app;
}
