import { type FormEvent, useEffect, useState } from 'react';
import type {
  AdapterMode,
  AgentId,
  CreateSessionRequest,
  SessionMode,
} from '@great-ai/shared';
import { AGENT_META, AGENT_ORDER, WORKFLOW_PRESETS, formatRoleChain } from './agentMeta';

interface NewSessionModalProps {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onCreate: (req: CreateSessionRequest) => Promise<void>;
}

export default function NewSessionModal({
  open,
  busy,
  onClose,
  onCreate,
}: NewSessionModalProps) {
  const [goal, setGoal] = useState(WORKFLOW_PRESETS[0].goal);
  const [cwd, setCwd] = useState(WORKFLOW_PRESETS[0].defaultCwd);
  const [adapterMode, setAdapterMode] = useState<AdapterMode>('mock');
  const [executionMode, setExecutionMode] = useState<SessionMode>('auto');
  const [maxLoops, setMaxLoops] = useState(WORKFLOW_PRESETS[0].maxLoops);
  const [planner, setPlanner] = useState<AgentId>(WORKFLOW_PRESETS[0].roles.planner);
  const [coder, setCoder] = useState<AgentId>(WORKFLOW_PRESETS[0].roles.coder);
  const [reviewer, setReviewer] = useState<AgentId>(WORKFLOW_PRESETS[0].roles.reviewer);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!goal.trim()) {
      setError('협업 목표를 입력해 주세요.');
      return;
    }
    setError(null);
    try {
      await onCreate({
        goal: goal.trim(),
        cwd: cwd.trim() || undefined,
        adapterMode,
        executionMode,
        maxLoops: Math.max(1, Math.floor(maxLoops)),
        roles: { planner, coder, reviewer },
        autoStart: true,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '세션 생성에 실패했습니다.');
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-session-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="modal-card" onSubmit={handleSubmit}>
        <div className="modal-header">
          <h2 id="new-session-modal-title">새 협업 세션 만들기</h2>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            닫기
          </button>
        </div>

        <div className="modal-body">
          <div className="preset-row">
            {WORKFLOW_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="preset-chip"
                onClick={() => {
                  setGoal(preset.goal);
                  setCwd(preset.defaultCwd);
                  setPlanner(preset.roles.planner);
                  setCoder(preset.roles.coder);
                  setReviewer(preset.roles.reviewer);
                  setMaxLoops(preset.maxLoops);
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
            <label htmlFor="modal-goal">협업 목표</label>
            <textarea
              id="modal-goal"
              className="textarea"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="세 AI가 함께 수행할 목표를 입력하세요"
            />
          </div>

          <div className="field">
            <label htmlFor="modal-cwd">작업 폴더 (cwd)</label>
            <input
              id="modal-cwd"
              type="text"
              className="input mono"
              value={cwd}
              onChange={(e) => setCwd(e.target.value)}
            />
          </div>

          <div className="field-grid-2">
            <div className="field">
              <label htmlFor="modal-adapter">실행 어댑터</label>
              <select
                id="modal-adapter"
                className="select"
                value={adapterMode}
                onChange={(e) => setAdapterMode(e.target.value as AdapterMode)}
              >
                <option value="mock">Mock 테스트 (API/CLI 불필요)</option>
                <option value="cli">실제 로컬 CLI</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="modal-exec-mode">진행 모드</label>
              <select
                id="modal-exec-mode"
                className="select"
                value={executionMode}
                onChange={(e) => setExecutionMode(e.target.value as SessionMode)}
              >
                <option value="auto">자동 토스</option>
                <option value="step">단계별 승인</option>
              </select>
            </div>
          </div>

          <div className="field-grid-3">
            <div className="field">
              <label htmlFor="modal-role-planner">기획자</label>
              <select
                id="modal-role-planner"
                className="select"
                value={planner}
                onChange={(e) => setPlanner(e.target.value as AgentId)}
              >
                {AGENT_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {AGENT_META[id].shortName}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="modal-role-coder">구현자</label>
              <select
                id="modal-role-coder"
                className="select"
                value={coder}
                onChange={(e) => setCoder(e.target.value as AgentId)}
              >
                {AGENT_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {AGENT_META[id].shortName}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="modal-role-reviewer">검수자</label>
              <select
                id="modal-role-reviewer"
                className="select"
                value={reviewer}
                onChange={(e) => setReviewer(e.target.value as AgentId)}
              >
                {AGENT_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {AGENT_META[id].shortName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field" style={{ maxWidth: 180 }}>
            <label htmlFor="modal-max-loops">최대 자동 토스 횟수</label>
            <input
              id="modal-max-loops"
              type="number"
              className="input"
              min={1}
              max={50}
              value={maxLoops}
              onChange={(e) => setMaxLoops(Number(e.target.value) || 5)}
            />
          </div>

          {error && <div className="error-inline">{error}</div>}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            취소
          </button>
          <button
            id="btn-modal-create"
            type="submit"
            className="btn btn-primary"
            disabled={busy}
          >
            {busy ? '생성 중…' : '생성하고 시작'}
          </button>
        </div>
      </form>
    </div>
  );
}
