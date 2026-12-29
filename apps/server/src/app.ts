import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AdapterMode, AgentId, RunRequest } from '@great-ai/shared';
import { createAdapterRegistry, runDoctor } from './adapters/registry.js';

const VALID_AGENTS = new Set<AgentId>(['codex', 'agy', 'claude']);

function parseMode(raw: unknown): AdapterMode {
  return raw === 'mock' ? 'mock' : 'cli';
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

  if (typeof agent !== 'string' || !VALID_AGENTS.has(agent as AgentId)) {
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
      agent: agent as AgentId,
      prompt,
      mode: candidate.mode as AdapterMode | undefined,
      cwd: candidate.cwd as string | undefined,
      timeoutMs: candidate.timeoutMs as number | undefined,
    },
  };
}

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  await app.register(cors, { origin: true });

  app.get('/api/health', async () => {
    return { ok: true, service: 'great-ai-server' };
  });

  app.get('/api/doctor', async (request) => {
    const query = request.query as { mode?: unknown };
    const mode = parseMode(query?.mode);
    return runDoctor(mode);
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

  return app;
}
