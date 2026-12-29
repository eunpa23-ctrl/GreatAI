import { type FormEvent, useEffect, useRef, useState } from 'react';
import type {
  AdapterMode,
  AgentId,
  CreateSessionRequest,
  PipelineRoles,
  Session,
  SessionMessage,
  SessionMode,
  UpdateSessionSettingsRequest,
  UserInterventionRequest,
} from '@great-ai/shared';
import {
  AGENT_META,
  AGENT_ORDER,
  WORKFLOW_PRESETS,
  formatRoleChain,
  formatSessionStatus,
  formatTargetLabel,
  formatTime,
  stripTrailingHandoffJson,
} from './agentMeta';

export interface LiveStreamState {
  agent: AgentId;
  command: string;
  stdout: string;
  stderr: string;
}

interface ChatRoomProps {
  visibleOnMobile: boolean;
  session: Session | null;
  messages: SessionMessage[];
  liveStream: LiveStreamState | null;
  busy: boolean;
  onQuickStart: (req: CreateSessionRequest) => Promise<void>;
  onStart: () => Promise<void>;
  onPause: () => Promise<void>;
  onApprove: (body: { target?: AgentId; instruction?: string }) => Promise<void>;
  onUpdateSettings: (patch: UpdateSessionSettingsRequest) => Promise<void>;
  onIntervene: (req: UserInterventionRequest) => Promise<void>;
}

export default function ChatRoom({
  visibleOnMobile,
  session,
  messages,
  liveStream,
  busy,
  onQuickStart,
  onStart,
  onPause,
  onApprove,
  onUpdateSettings,
  onIntervene,
}: ChatRoomProps) {
  // Quick-start empty state controls
  const [quickGoal, setQuickGoal] = useState(WORKFLOW_PRESETS[0].goal);
  const [quickCwd, setQuickCwd] = useState(WORKFLOW_PRESETS[0].defaultCwd);
  const [quickRoles, setQuickRoles] = useState<PipelineRoles>(WORKFLOW_PRESETS[0].roles);
  const [quickMaxLoops, setQuickMaxLoops] = useState(WORKFLOW_PRESETS[0].maxLoops);
  const [quickAdapterMode, setQuickAdapterMode] = useState<AdapterMode>('mock');
  const [quickExecutionMode, setQuickExecutionMode] = useState<SessionMode>('auto');

  // Approval gate override state
  const [approveTarget, setApproveTarget] = useState<AgentId>('agy');
  const [approveInstruction, setApproveInstruction] = useState('');

  // Intervention composer state
  const [interveneTarget, setInterveneTarget] = useState<AgentId | 'auto'>('auto');
  const [interveneText, setInterveneText] = useState('');

  const streamRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (session?.pendingHandoff) {
      setApproveTarget(session.pendingHandoff.to);
      setApproveInstruction(session.pendingHandoff.instruction);
    }
  }, [session?.pendingHandoff]);

  useEffect(() => {
    const el = streamRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, liveStream?.stdout, liveStream?.stderr]);

  const handleQuickStartSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickGoal.trim()) return;
    await onQuickStart({
      goal: quickGoal.trim(),
      cwd: quickCwd.trim() || undefined,
      roles: quickRoles,
      maxLoops: quickMaxLoops,
      adapterMode: quickAdapterMode,
      executionMode: quickExecutionMode,
      autoStart: true,
    });
  };

  const handleInterveneSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const text = interveneText.trim();
    if (!text) return;
    setInterveneText('');
    await onIntervene({
      content: text,
      target: interveneTarget,
      resume: true,
    });
  };

  if (!session) {
    return (
      <section className={`col-center ${visibleOnMobile ? 'mobile-visible' : ''}`}>
        <div className="chat-stream">
          <form className="empty-studio" onSubmit={handleQuickStartSubmit}>
            <div>
              <h2>새 3-AI 협업 세션 시작하기</h2>
              <p>
                목표를 한 번만 입력하면 기획 → 구현 → 검수 → 수정 → 승인까지 세 에이전트가 한 창에서 자동으로 결과를 주고받습니다.
              </p>
            </div>

            <div className="preset-row">
              {WORKFLOW_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  id={`preset-${preset.id}`}
                  type="button"
                  className="preset-chip"
                  onClick={() => {
                    setQuickGoal(preset.goal);
                    setQuickCwd(preset.defaultCwd);
                    setQuickRoles(preset.roles);
                    setQuickMaxLoops(preset.maxLoops);
                  }}
                >
                  <strong>{preset.title}</strong>
                  <span>
                    {formatRoleChain(preset.roles)} · 최대 {preset.maxLoops}회 · {preset.defaultCwd}
                  </span>
                </button>
              ))}
            </div>

            <div className="field">
              <label htmlFor="quickstart-goal">협업 목표</label>
              <textarea
                id="quickstart-goal"
                className="textarea"
                value={quickGoal}
                onChange={(e) => setQuickGoal(e.target.value)}
                placeholder="예: 유튜브 쇼츠 자동 컷편집 & 한글 자막 파이썬 도구를 만들어줘"
              />
            </div>

            <div className="quickstart-options">
              <div className="quickstart-toggles">
                <div className="segmented" role="group" aria-label="실행 어댑터 모드">
                  <button
                    id="quickstart-adapter-mock"
                    type="button"
                    className={quickAdapterMode === 'mock' ? 'active' : ''}
                    onClick={() => setQuickAdapterMode('mock')}
                  >
                    Mock 테스트
                  </button>
                  <button
                    id="quickstart-adapter-cli"
                    type="button"
                    className={quickAdapterMode === 'cli' ? 'active' : ''}
                    onClick={() => setQuickAdapterMode('cli')}
                  >
                    실제 CLI
                  </button>
                </div>

                <div className="segmented" role="group" aria-label="토스 진행 모드">
                  <button
                    id="quickstart-mode-auto"
                    type="button"
                    className={quickExecutionMode === 'auto' ? 'active' : ''}
                    onClick={() => setQuickExecutionMode('auto')}
                  >
                    자동 토스
                  </button>
                  <button
                    id="quickstart-mode-step"
                    type="button"
                    className={quickExecutionMode === 'step' ? 'active' : ''}
                    onClick={() => setQuickExecutionMode('step')}
                  >
                    단계별 승인
                  </button>
                </div>
              </div>

              <button
                id="btn-quickstart-submit"
                type="submit"
                className="btn btn-primary"
                disabled={busy || !quickGoal.trim()}
              >
                {busy ? '시작하는 중…' : '협업 시작하기'}
              </button>
            </div>
          </form>
        </div>
      </section>
    );
  }

  const statusInfo = formatSessionStatus(session.status);
  const { planner, coder, reviewer } = session.roles;
  const activeAgent = session.activeAgent;

  const getStepClass = (step: 'plan' | 'code' | 'review' | 'done') => {
    if (session.status === 'completed') {
      return step === 'done' ? 'done' : 'done';
    }
    if (step === 'plan' && activeAgent === planner && session.status === 'running') return 'current';
    if (step === 'code' && activeAgent === coder && session.status === 'running') return 'current';
    if (step === 'review' && activeAgent === reviewer && session.status === 'running') return 'current';
    if (step === 'plan' && messages.some((m) => m.sender === planner)) return 'done';
    if (step === 'code' && messages.some((m) => m.sender === coder)) return 'done';
    if (step === 'review' && messages.some((m) => m.sender === reviewer)) return 'done';
    return '';
  };

  return (
    <section className={`col-center ${visibleOnMobile ? 'mobile-visible' : ''}`}>
      {/* Session Header */}
      <div className="chat-header">
        <div className="chat-header-top">
          <div className="chat-title-group">
            <h2 className="chat-title" title={session.title}>
              {session.title}
            </h2>
            <span id="active-session-status" className={`badge badge-${statusInfo.tone}`}>
              {statusInfo.label}
            </span>
            <span className="badge badge-neutral mono">
              {session.loopCount}/{session.maxLoops}
            </span>
          </div>

          <div className="chat-controls">
            <div className="segmented" role="group" aria-label="세션 진행 모드">
              <button
                id="btn-mode-auto"
                type="button"
                className={session.executionMode === 'auto' ? 'active' : ''}
                onClick={() => void onUpdateSettings({ executionMode: 'auto' })}
              >
                자동 토스
              </button>
              <button
                id="btn-mode-step"
                type="button"
                className={session.executionMode === 'step' ? 'active' : ''}
                onClick={() => void onUpdateSettings({ executionMode: 'step' })}
              >
                단계별 승인
              </button>
            </div>

            {session.status === 'running' ? (
              <button
                id="btn-session-pause"
                type="button"
                className="btn btn-sm"
                onClick={() => void onPause()}
                disabled={busy}
              >
                일시정지
              </button>
            ) : session.status !== 'completed' ? (
              <button
                id="btn-session-start"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void onStart()}
                disabled={busy}
              >
                {session.status === 'paused' ? '이어서 실행' : '시작'}
              </button>
            ) : null}
          </div>
        </div>

        {/* 4-Step Pipeline Stepper */}
        <div className="stepper" aria-label="협업 파이프라인 단계">
          <span className={`step-node ${getStepClass('plan')}`}>
            1. {AGENT_META[planner].shortName} (기획)
          </span>
          <span className="step-sep">→</span>
          <span className={`step-node ${getStepClass('code')}`}>
            2. {AGENT_META[coder].shortName} (코딩)
          </span>
          <span className="step-sep">→</span>
          <span className={`step-node ${getStepClass('review')}`}>
            3. {AGENT_META[reviewer].shortName} (검수)
          </span>
          <span className="step-sep">→</span>
          <span className={`step-node ${getStepClass('done')}`}>4. 완료</span>
        </div>
      </div>

      {/* Shared Message Stream */}
      <div className="chat-stream" ref={streamRef}>
        {messages.map((msg) => {
          const meta = AGENT_META[msg.sender] ?? AGENT_META.system;
          const { body, rawJson } = stripTrailingHandoffJson(msg.content);
          const roleBadgeTone =
            msg.roleTag === '최종 승인'
              ? 'success'
              : msg.roleTag === '검수 피드백'
                ? 'warning'
                : msg.sender === 'system'
                  ? 'error'
                  : 'neutral';

          return (
            <article key={msg.id} className={`msg-card ${meta.accentClass}`}>
              <div className="msg-head">
                <div className="msg-author">
                  <span className="msg-name">{meta.name}</span>
                  <span className={`badge badge-${roleBadgeTone}`}>{msg.roleTag}</span>
                </div>
                <span className="msg-meta">{formatTime(msg.createdAt)}</span>
              </div>

              {msg.cliCommand && (
                <div className="msg-cli">
                  <span className="msg-cli-cmd">$ {msg.cliCommand}</span>
                  <span className="msg-cli-stats">
                    {msg.exitCode !== undefined && msg.exitCode !== null ? `exit ${msg.exitCode}` : ''}
                    {msg.durationMs !== undefined ? ` · ${msg.durationMs}ms` : ''}
                  </span>
                </div>
              )}

              <div className="msg-body">{body}</div>

              {rawJson && (
                <details className="json-details">
                  <summary>핸드오프 JSON 원본 보기</summary>
                  <pre>{rawJson}</pre>
                </details>
              )}

              {msg.handoff && (
                <div className="msg-handoff">
                  <span>
                    ↪ 다음 토스: <strong>{formatTargetLabel(msg.handoff.next)}</strong>
                  </span>
                  {msg.handoff.summary && <span>· {msg.handoff.summary}</span>}
                  {msg.handoffSource === 'fallback' && (
                    <span className="handoff-fallback">폴백 라우팅</span>
                  )}
                </div>
              )}
            </article>
          );
        })}

        {/* Live Streaming Card */}
        {liveStream && (
          <article className={`msg-card ${AGENT_META[liveStream.agent].accentClass}`}>
            <div className="msg-head">
              <div className="msg-author">
                <span className="dot dot-working" />
                <span className="msg-name">{AGENT_META[liveStream.agent].name}</span>
                <span className="badge badge-active">실시간 응답 중</span>
              </div>
            </div>
            {liveStream.command && (
              <div className="msg-cli">
                <span className="msg-cli-cmd">$ {liveStream.command}</span>
              </div>
            )}
            <div className="msg-body">
              {liveStream.stdout || liveStream.stderr || '명령 실행 결과를 기다리는 중…'}
              <span className="stream-cursor" />
            </div>
          </article>
        )}
      </div>

      {/* Approval Gate Banner */}
      {session.status === 'waiting_approval' && session.pendingHandoff && (
        <div className="approval-gate" id="approval-gate-banner">
          <div className="approval-gate-top">
            <span className="approval-title">
              {session.pendingHandoff.reason === 'max_loops_reached'
                ? `최대 자동 토스 횟수(${session.maxLoops}회) 도달 — 계속하려면 승인하세요`
                : '단계별 승인 대기 — 다음 에이전트 토스 확인'}
            </span>
            <span className="badge badge-warning">{session.pendingHandoff.summary}</span>
          </div>

          <div className="approval-controls">
            <select
              id="approve-target-select"
              className="select"
              style={{ width: 145 }}
              value={approveTarget}
              onChange={(e) => setApproveTarget(e.target.value as AgentId)}
            >
              {AGENT_ORDER.map((id) => (
                <option key={id} value={id}>
                  {AGENT_META[id].shortName}
                </option>
              ))}
            </select>
            <input
              id="approve-instruction-input"
              type="text"
              className="input"
              style={{ flex: 1, minWidth: 180 }}
              value={approveInstruction}
              onChange={(e) => setApproveInstruction(e.target.value)}
              placeholder="다음 담당자에게 전달할 지시문"
            />
            <button
              id="btn-approve-handoff"
              type="button"
              className="btn btn-warning"
              disabled={busy}
              onClick={() =>
                void onApprove({
                  target: approveTarget,
                  instruction: approveInstruction.trim() || undefined,
                })
              }
            >
              승인하고 토스
            </button>
          </div>
        </div>
      )}

      {/* Paused / Failed / Waiting User Banner */}
      {session.status === 'failed' && (
        <div className="status-banner error">
          <span>오류: {session.lastError ?? '에이전트 실행이 실패했습니다.'}</span>
          <button type="button" className="btn btn-sm" onClick={() => void onStart()}>
            다시 시도
          </button>
        </div>
      )}
      {session.status === 'waiting_user' && (
        <div className="status-banner">
          <span>에이전트가 사용자 확인을 요청했습니다. 아래 입력창에 방향을 입력해 주세요.</span>
        </div>
      )}

      {/* User Intervention Bar */}
      <form className="composer" onSubmit={handleInterveneSubmit}>
        <div className="composer-row">
          <select
            id="intervene-target"
            className="select composer-select"
            value={interveneTarget}
            onChange={(e) => setInterveneTarget(e.target.value as AgentId | 'auto')}
          >
            <option value="auto">자동 라우팅</option>
            {AGENT_ORDER.map((id) => (
              <option key={id} value={id}>
                {AGENT_META[id].shortName}
              </option>
            ))}
          </select>

          <input
            id="intervene-input"
            type="text"
            className="input"
            value={interveneText}
            onChange={(e) => setInterveneText(e.target.value)}
            placeholder="중간 개입 또는 추가 지시 입력 (예: 한글 폰트 깨짐도 같이 검수해줘)"
          />

          <button
            id="btn-intervene-send"
            type="submit"
            className="btn btn-primary"
            disabled={busy || !interveneText.trim()}
          >
            전송
          </button>
        </div>
      </form>
    </section>
  );
}
