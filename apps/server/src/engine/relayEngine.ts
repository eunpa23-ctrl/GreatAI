import { existsSync } from 'node:fs';
import type {
  AdapterMode,
  AgentId,
  AgentRole,
  CreateSessionRequest,
  GitDiffSnapshot,
  HandoffPayload,
  MessageRoleTag,
  PendingHandoff,
  PipelineRoles,
  Session,
  SessionDetail,
  SessionStreamEvent,
  UpdateSessionSettingsRequest,
  UserInterventionRequest,
} from '@great-ai/shared';
import { expandHomePath } from '../adapters/processRunner.js';
import { createAdapterRegistry } from '../adapters/registry.js';
import type { CliAdapter } from '../adapters/types.js';
import { SessionStore } from '../store/sessionStore.js';
import { captureGitDiff } from './gitDiff.js';
import { parseHandoff } from './handoffParser.js';
import { buildAgentPrompt } from './promptBuilder.js';

export type SessionEventListener = (event: SessionStreamEvent) => void;

export const DEFAULT_ROLES: PipelineRoles = {
  planner: 'codex',
  coder: 'agy',
  reviewer: 'claude',
};

export const DEFAULT_MAX_LOOPS = 5;

export interface RelayEngineOptions {
  store: SessionStore;
  adapterFactory?: (mode: AdapterMode) => Record<AgentId, CliAdapter>;
  diffCollector?: (cwd: string) => Promise<GitDiffSnapshot>;
}

function getAgentRole(agent: AgentId, roles: PipelineRoles): AgentRole {
  if (agent === roles.coder) return 'coder';
  if (agent === roles.reviewer) return 'reviewer';
  return 'planner';
}

function getRoleTag(
  sender: AgentId,
  roles: PipelineRoles,
  handoff?: HandoffPayload,
): MessageRoleTag {
  if (sender === roles.planner) return '기획 지시';
  if (sender === roles.coder) return '구현 결과';
  if (sender === roles.reviewer) {
    return handoff?.status === 'done' ? '최종 승인' : '검수 피드백';
  }
  return '시스템';
}

function inferAutoTarget(content: string, roles: PipelineRoles): AgentId {
  if (/검수|리뷰|review/i.test(content)) return roles.reviewer;
  if (/기획|설계|plan|spec/i.test(content)) return roles.planner;
  return roles.coder;
}

export class RelayEngine {
  private readonly store: SessionStore;
  private readonly adapterFactory: (mode: AdapterMode) => Record<AgentId, CliAdapter>;
  private readonly diffCollector: (cwd: string) => Promise<GitDiffSnapshot>;
  private readonly runningLocks = new Set<string>();
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly listeners = new Map<string, Set<SessionEventListener>>();

  constructor(options: RelayEngineOptions) {
    this.store = options.store;
    this.adapterFactory = options.adapterFactory ?? createAdapterRegistry;
    this.diffCollector = options.diffCollector ?? captureGitDiff;
  }

  private emit(sessionId: string, event: SessionStreamEvent): void {
    const subs = this.listeners.get(sessionId);
    if (!subs) return;
    for (const listener of subs) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors.
      }
    }
  }

  subscribe(sessionId: string, listener: SessionEventListener): () => void {
    let subs = this.listeners.get(sessionId);
    if (!subs) {
      subs = new Set();
      this.listeners.set(sessionId, subs);
    }
    subs.add(listener);
    return () => {
      subs?.delete(listener);
      if (subs && subs.size === 0) {
        this.listeners.delete(sessionId);
      }
    };
  }

  listSessions(): Session[] {
    return this.store.listSessions();
  }

  getSessionDetail(sessionId: string): SessionDetail | null {
    return this.store.getSessionDetail(sessionId);
  }

  createSession(req: CreateSessionRequest): SessionDetail {
    const goal = req.goal.trim();
    const title = req.title?.trim() || (goal.length > 48 ? `${goal.slice(0, 45)}...` : goal);
    const cwd = expandHomePath(req.cwd);
    const adapterMode: AdapterMode = req.adapterMode === 'cli' ? 'cli' : 'mock';
    const executionMode = req.executionMode === 'step' ? 'step' : 'auto';
    const roles: PipelineRoles = {
      planner: req.roles?.planner ?? DEFAULT_ROLES.planner,
      coder: req.roles?.coder ?? DEFAULT_ROLES.coder,
      reviewer: req.roles?.reviewer ?? DEFAULT_ROLES.reviewer,
    };
    const maxLoops =
      typeof req.maxLoops === 'number' && Number.isFinite(req.maxLoops) && req.maxLoops >= 1
        ? Math.floor(req.maxLoops)
        : DEFAULT_MAX_LOOPS;

    const session = this.store.createSession({
      title,
      goal,
      cwd,
      adapterMode,
      executionMode,
      roles,
      maxLoops,
      status: 'idle',
    });

    const userMsg = this.store.addMessage({
      sessionId: session.id,
      sender: 'user',
      roleTag: '사용자 지시',
      content: goal,
    });
    this.emit(session.id, { type: 'message_added', message: userMsg });

    if (req.autoStart !== false) {
      this.launchLoop(session.id, roles.planner, goal);
    }

    return this.store.getSessionDetail(session.id)!;
  }

  async start(sessionId: string): Promise<Session> {
    const session = this.store.getSession(sessionId);
    if (!session) {
      throw new Error(`세션을 찾을 수 없습니다: ${sessionId}`);
    }
    if (this.runningLocks.has(sessionId)) {
      return session;
    }

    const startAgent = session.pendingHandoff?.to ?? session.roles.planner;
    const instruction = session.pendingHandoff?.instruction ?? session.goal;

    const updated = this.store.updateSession(sessionId, {
      pendingHandoff: null,
      lastError: null,
    });
    this.emit(sessionId, { type: 'session_updated', session: updated });

    this.launchLoop(sessionId, startAgent, instruction);
    return this.store.getSession(sessionId)!;
  }

  async approveHandoff(
    sessionId: string,
    opts?: { target?: AgentId; instruction?: string },
  ): Promise<Session> {
    const session = this.store.getSession(sessionId);
    if (!session) {
      throw new Error(`세션을 찾을 수 없습니다: ${sessionId}`);
    }
    if (!session.pendingHandoff) {
      throw new Error('승인 대기 중인 핸드오프가 없습니다.');
    }
    if (this.runningLocks.has(sessionId)) {
      return session;
    }

    const pending = session.pendingHandoff;
    const nextAgent = opts?.target ?? pending.to;
    const instruction = opts?.instruction?.trim() || pending.instruction;
    const maxLoops =
      pending.reason === 'max_loops_reached' ? session.maxLoops + DEFAULT_MAX_LOOPS : session.maxLoops;

    const updated = this.store.updateSession(sessionId, {
      maxLoops,
      pendingHandoff: null,
      lastError: null,
    });
    this.emit(sessionId, { type: 'session_updated', session: updated });

    this.launchLoop(sessionId, nextAgent, instruction);
    return this.store.getSession(sessionId)!;
  }

  pause(sessionId: string): Session {
    const session = this.store.getSession(sessionId);
    if (!session) {
      throw new Error(`세션을 찾을 수 없습니다: ${sessionId}`);
    }

    const controller = this.activeControllers.get(sessionId);
    if (controller && !controller.signal.aborted) {
      controller.abort();
    }

    const pendingHandoff: PendingHandoff | undefined = session.pendingHandoff
      ? session.pendingHandoff
      : session.activeAgent
        ? {
            from: 'system',
            to: session.activeAgent,
            instruction: '일시정지된 작업을 이어서 진행하세요.',
            summary: '사용자 일시정지',
            reason: 'paused',
          }
        : undefined;

    const updated = this.store.updateSession(sessionId, {
      status: 'paused',
      activeAgent: null,
      pendingHandoff: pendingHandoff ?? null,
    });
    this.emit(sessionId, { type: 'session_updated', session: updated });
    return updated;
  }

  updateSettings(sessionId: string, patch: UpdateSessionSettingsRequest): Session {
    const session = this.store.getSession(sessionId);
    if (!session) {
      throw new Error(`세션을 찾을 수 없습니다: ${sessionId}`);
    }

    const roles: PipelineRoles = patch.roles
      ? {
          planner: patch.roles.planner ?? session.roles.planner,
          coder: patch.roles.coder ?? session.roles.coder,
          reviewer: patch.roles.reviewer ?? session.roles.reviewer,
        }
      : session.roles;

    const maxLoops =
      patch.maxLoops !== undefined
        ? Math.max(1, Math.floor(patch.maxLoops))
        : session.maxLoops;

    const updated = this.store.updateSession(sessionId, {
      executionMode: patch.executionMode ?? session.executionMode,
      maxLoops,
      roles,
    });
    this.emit(sessionId, { type: 'session_updated', session: updated });
    return updated;
  }

  async intervene(sessionId: string, req: UserInterventionRequest): Promise<SessionDetail> {
    const session = this.store.getSession(sessionId);
    if (!session) {
      throw new Error(`세션을 찾을 수 없습니다: ${sessionId}`);
    }

    // Abort any running step cleanly before appending user intervention.
    const existingController = this.activeControllers.get(sessionId);
    if (existingController && !existingController.signal.aborted) {
      existingController.abort();
      await this.waitForLockRelease(sessionId, 3000);
    }

    const targetAgent: AgentId =
      req.target && req.target !== 'auto'
        ? req.target
        : inferAutoTarget(req.content, session.roles);

    const userMsg = this.store.addMessage({
      sessionId,
      sender: 'user',
      roleTag: '사용자 지시',
      content: req.content.trim(),
    });
    this.emit(sessionId, { type: 'message_added', message: userMsg });

    if (req.resume !== false) {
      const updated = this.store.updateSession(sessionId, {
        pendingHandoff: null,
        lastError: null,
      });
      this.emit(sessionId, { type: 'session_updated', session: updated });
      this.launchLoop(sessionId, targetAgent, req.content.trim());
    } else {
      const pending: PendingHandoff = {
        from: 'user',
        to: targetAgent,
        instruction: req.content.trim(),
        summary: '사용자 추가 지시 전달 대기',
        reason: 'step_approval',
      };
      const updated = this.store.updateSession(sessionId, {
        status: 'waiting_approval',
        activeAgent: null,
        pendingHandoff: pending,
      });
      this.emit(sessionId, { type: 'session_updated', session: updated });
      this.emit(sessionId, { type: 'approval_required', sessionId, pending });
    }

    return this.store.getSessionDetail(sessionId)!;
  }

  async waitForIdle(sessionId: string, timeoutMs = 10000): Promise<SessionDetail> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const detail = this.store.getSessionDetail(sessionId);
      if (!detail) {
        throw new Error(`세션을 찾을 수 없습니다: ${sessionId}`);
      }
      if (!this.runningLocks.has(sessionId) && detail.session.status !== 'running') {
        return detail;
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    const finalDetail = this.store.getSessionDetail(sessionId);
    if (!finalDetail) {
      throw new Error(`세션을 찾을 수 없습니다: ${sessionId}`);
    }
    return finalDetail;
  }

  private async waitForLockRelease(sessionId: string, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (this.runningLocks.has(sessionId) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  shutdown(): void {
    for (const controller of this.activeControllers.values()) {
      if (!controller.signal.aborted) {
        controller.abort();
      }
    }
    this.activeControllers.clear();
  }

  private launchLoop(sessionId: string, firstAgent: AgentId, firstInstruction: string): void {
    if (this.runningLocks.has(sessionId)) {
      return;
    }
    this.runningLocks.add(sessionId);
    const controller = new AbortController();
    this.activeControllers.set(sessionId, controller);

    const runningSession = this.store.updateSession(sessionId, {
      status: 'running',
      activeAgent: firstAgent,
      pendingHandoff: null,
      lastError: null,
    });
    this.emit(sessionId, { type: 'session_updated', session: runningSession });

    void this.runLoop(sessionId, firstAgent, firstInstruction, controller).finally(() => {
      if (this.activeControllers.get(sessionId) === controller) {
        this.activeControllers.delete(sessionId);
      }
      this.runningLocks.delete(sessionId);
    });
  }

  private async runLoop(
    sessionId: string,
    initialAgent: AgentId,
    initialInstruction: string,
    controller: AbortController,
  ): Promise<void> {
    let nextAgent: AgentId | null = initialAgent;
    let nextInstruction = initialInstruction;

    try {
      while (nextAgent !== null) {
        if (controller.signal.aborted) {
          break;
        }

        const currentSession = this.store.getSession(sessionId);
        if (!currentSession) break;

        if (currentSession.loopCount >= currentSession.maxLoops) {
          const pending: PendingHandoff = {
            from: 'system',
            to: nextAgent,
            instruction: nextInstruction,
            summary: `최대 자동 토스 횟수(${currentSession.maxLoops}회) 도달`,
            reason: 'max_loops_reached',
          };
          const paused = this.store.updateSession(sessionId, {
            status: 'waiting_approval',
            activeAgent: null,
            pendingHandoff: pending,
          });
          this.emit(sessionId, { type: 'session_updated', session: paused });
          this.emit(sessionId, { type: 'approval_required', sessionId, pending });
          return;
        }

        const running = this.store.updateSession(sessionId, {
          status: 'running',
          activeAgent: nextAgent,
          pendingHandoff: null,
        });
        this.emit(sessionId, { type: 'session_updated', session: running });

        const messages = this.store.getMessages(sessionId);
        let latestDiff: GitDiffSnapshot | undefined;
        for (let i = messages.length - 1; i >= 0; i--) {
          if (messages[i].diffSnapshot) {
            latestDiff = messages[i].diffSnapshot;
            break;
          }
        }

        const prompt = buildAgentPrompt({
          session: running,
          targetAgent: nextAgent,
          messages,
          instruction: nextInstruction,
          latestDiff,
        });

        if (running.adapterMode === 'cli' && !existsSync(running.cwd)) {
          const errorMsg = `작업 폴더를 찾을 수 없습니다: '${running.cwd}'. 폴더를 먼저 생성하거나 존재하는 경로를 선택하세요.`;
          const sysMsg = this.store.addMessage({
            sessionId,
            sender: 'system',
            roleTag: '시스템',
            content: errorMsg,
          });
          this.emit(sessionId, { type: 'message_added', message: sysMsg });

          const failed = this.store.updateSession(sessionId, {
            status: 'failed',
            activeAgent: null,
            lastError: errorMsg,
          });
          this.emit(sessionId, { type: 'error', sessionId, message: errorMsg });
          this.emit(sessionId, { type: 'session_updated', session: failed });
          return;
        }

        const registry = this.adapterFactory(running.adapterMode);
        const adapter = registry[nextAgent];
        const role = getAgentRole(nextAgent, running.roles);

        const result = await adapter.run({
          prompt,
          cwd: running.cwd,
          role,
          signal: controller.signal,
          onEvent: (event) => {
            this.emit(sessionId, { type: 'agent_event', sessionId, event });
          },
        });

        if (controller.signal.aborted || result.aborted) {
          const paused = this.store.updateSession(sessionId, {
            status: 'paused',
            activeAgent: null,
            pendingHandoff: {
              from: 'system',
              to: nextAgent,
              instruction: nextInstruction,
              summary: '실행 중단됨 (재개 가능)',
              reason: 'paused',
            },
          });
          this.emit(sessionId, { type: 'session_updated', session: paused });
          return;
        }

        if (result.exitCode !== 0) {
          const errorMsg =
            result.stderr.trim() ||
            `${nextAgent} 실행이 비정상 종료되었습니다 (exitCode=${String(result.exitCode)}).`;
          const sysMsg = this.store.addMessage({
            sessionId,
            sender: 'system',
            roleTag: '시스템',
            content: `실행 오류: ${errorMsg}`,
            cliCommand: `${result.command} ${result.args[0] ?? ''}`.trim(),
            exitCode: result.exitCode,
            durationMs: result.durationMs,
          });
          this.emit(sessionId, { type: 'message_added', message: sysMsg });

          const failed = this.store.updateSession(sessionId, {
            status: 'failed',
            activeAgent: null,
            lastError: errorMsg,
          });
          this.emit(sessionId, { type: 'error', sessionId, message: errorMsg });
          this.emit(sessionId, { type: 'session_updated', session: failed });
          return;
        }

        // Capture git diff after coder runs (or always safely checks repo).
        let capturedDiff: GitDiffSnapshot | undefined;
        if (nextAgent === running.roles.coder) {
          capturedDiff = await this.diffCollector(running.cwd);
          this.emit(sessionId, { type: 'diff_updated', sessionId, diff: capturedDiff });
        }

        const parsed = parseHandoff(result.stdout, nextAgent, running.roles);
        const roleTag = getRoleTag(nextAgent, running.roles, parsed.payload);

        const message = this.store.addMessage({
          sessionId,
          sender: nextAgent,
          roleTag,
          content: result.stdout.trim(),
          cliCommand: `${result.command} ${result.args[0] ?? ''}`.trim(),
          exitCode: result.exitCode,
          durationMs: result.durationMs,
          handoff: parsed.payload,
          handoffSource: parsed.source,
          diffSnapshot: capturedDiff,
        });
        this.emit(sessionId, { type: 'message_added', message });

        const nextLoopCount = running.loopCount + 1;

        if (parsed.payload.next === 'done' || parsed.payload.status === 'done') {
          const completed = this.store.updateSession(sessionId, {
            loopCount: nextLoopCount,
            status: 'completed',
            activeAgent: null,
            pendingHandoff: null,
          });
          this.emit(sessionId, { type: 'session_updated', session: completed });
          return;
        }

        if (parsed.payload.next === 'user' || parsed.payload.status === 'needs_user') {
          const waitingUser = this.store.updateSession(sessionId, {
            loopCount: nextLoopCount,
            status: 'waiting_user',
            activeAgent: null,
            pendingHandoff: null,
          });
          this.emit(sessionId, { type: 'session_updated', session: waitingUser });
          return;
        }

        const targetAfter = parsed.payload.next;

        // Re-read executionMode/maxLoops in case user changed settings mid-turn.
        const latestSession = this.store.getSession(sessionId) ?? running;
        if (latestSession.executionMode === 'step') {
          const pending: PendingHandoff = {
            from: nextAgent,
            to: targetAfter,
            instruction: parsed.payload.instruction,
            summary: parsed.payload.summary,
            reason: 'step_approval',
          };
          const waitingApproval = this.store.updateSession(sessionId, {
            loopCount: nextLoopCount,
            status: 'waiting_approval',
            activeAgent: null,
            pendingHandoff: pending,
          });
          this.emit(sessionId, { type: 'session_updated', session: waitingApproval });
          this.emit(sessionId, { type: 'approval_required', sessionId, pending });
          return;
        }

        if (nextLoopCount >= latestSession.maxLoops) {
          const pending: PendingHandoff = {
            from: nextAgent,
            to: targetAfter,
            instruction: parsed.payload.instruction,
            summary: `최대 자동 토스 횟수(${latestSession.maxLoops}회) 도달 — 계속하려면 승인하세요.`,
            reason: 'max_loops_reached',
          };
          const waitingApproval = this.store.updateSession(sessionId, {
            loopCount: nextLoopCount,
            status: 'waiting_approval',
            activeAgent: null,
            pendingHandoff: pending,
          });
          this.emit(sessionId, { type: 'session_updated', session: waitingApproval });
          this.emit(sessionId, { type: 'approval_required', sessionId, pending });
          return;
        }

        const stepped = this.store.updateSession(sessionId, {
          loopCount: nextLoopCount,
          status: 'running',
          activeAgent: targetAfter,
        });
        this.emit(sessionId, { type: 'session_updated', session: stepped });

        nextAgent = targetAfter;
        nextInstruction = parsed.payload.instruction;
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      const current = this.store.getSession(sessionId);
      if (current) {
        const failed = this.store.updateSession(sessionId, {
          status: 'failed',
          activeAgent: null,
          lastError: errorMsg,
        });
        this.emit(sessionId, { type: 'error', sessionId, message: errorMsg });
        this.emit(sessionId, { type: 'session_updated', session: failed });
      }
    }
  }
}
