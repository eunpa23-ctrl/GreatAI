import type {
  AdapterMode,
  AgentId,
  DoctorReport,
  Session,
  UpdateSessionSettingsRequest,
} from '@great-ai/shared';
import { AGENT_META, AGENT_ORDER, formatSessionStatus } from './agentMeta';

interface LeftSidebarProps {
  visibleOnMobile: boolean;
  doctorMode: AdapterMode;
  onChangeDoctorMode: (mode: AdapterMode) => void;
  doctor: DoctorReport | null;
  doctorLoading: boolean;
  onRefreshDoctor: () => void;
  sessions: Session[];
  selectedSessionId: string | null;
  activeSession: Session | null;
  onSelectSession: (id: string) => void;
  onOpenNewSession: () => void;
  onUpdateSettings: (patch: UpdateSessionSettingsRequest) => void;
}

export default function LeftSidebar({
  visibleOnMobile,
  doctorMode,
  onChangeDoctorMode,
  doctor,
  doctorLoading,
  onRefreshDoctor,
  sessions,
  selectedSessionId,
  activeSession,
  onSelectSession,
  onOpenNewSession,
  onUpdateSettings,
}: LeftSidebarProps) {
  return (
    <aside className={`col-left ${visibleOnMobile ? 'mobile-visible' : ''}`}>
      {/* Doctor / CLI Status */}
      <section className="sidebar-section">
        <div className="section-header">
          <h2 className="section-title">로컬 CLI 연결 상태</h2>
          <button
            id="btn-refresh-doctor"
            type="button"
            className="btn btn-sm"
            onClick={onRefreshDoctor}
            disabled={doctorLoading}
          >
            {doctorLoading ? '확인중…' : '새로고침'}
          </button>
        </div>

        <div className="segmented" role="group" aria-label="진단 모드">
          <button
            id="btn-doctor-cli"
            type="button"
            className={doctorMode === 'cli' ? 'active' : ''}
            onClick={() => onChangeDoctorMode('cli')}
          >
            실제 CLI
          </button>
          <button
            id="btn-doctor-mock"
            type="button"
            className={doctorMode === 'mock' ? 'active' : ''}
            onClick={() => onChangeDoctorMode('mock')}
          >
            Mock
          </button>
        </div>

        <div className="cli-list">
          {AGENT_ORDER.map((id) => {
            const meta = AGENT_META[id];
            const health = doctor?.agents.find((a) => a.id === id);
            const isWorking = activeSession?.activeAgent === id && activeSession.status === 'running';
            const dotClass = isWorking ? 'dot-working' : health?.installed ? 'dot-ok' : 'dot-off';

            return (
              <div key={id} className="cli-item">
                <div className="cli-item-top">
                  <span className="cli-item-name">
                    <span className={`dot ${dotClass}`} />
                    {meta.shortName}
                  </span>
                  {isWorking ? (
                    <span className="badge badge-active">작업중</span>
                  ) : health ? (
                    <span className={`badge ${health.installed ? 'badge-success' : 'badge-neutral'}`}>
                      {health.installed ? '준비됨' : '미설치'}
                    </span>
                  ) : (
                    <span className="badge badge-neutral">확인중</span>
                  )}
                </div>
                <div className="cli-item-meta">
                  <span className="mono">{health?.command ?? meta.cli}</span>
                  <span>{health?.version ?? meta.subscription}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Session List */}
      <section className="sidebar-section">
        <div className="section-header">
          <h2 className="section-title">협업 세션 목록</h2>
          <button id="btn-sidebar-new-session" type="button" className="btn btn-sm" onClick={onOpenNewSession}>
            + 새 세션
          </button>
        </div>

        {sessions.length === 0 ? (
          <div className="session-empty">
            아직 생성된 세션이 없습니다.
            <br />
            우측 화면에서 바로 시작해 보세요.
          </div>
        ) : (
          <div className="session-list">
            {sessions.map((s) => {
              const st = formatSessionStatus(s.status);
              const isSelected = s.id === selectedSessionId;
              return (
                <button
                  key={s.id}
                  id={`session-item-${s.id}`}
                  type="button"
                  className={`session-item ${isSelected ? 'active' : ''}`}
                  onClick={() => onSelectSession(s.id)}
                >
                  <div className="session-item-title">{s.title}</div>
                  <div className="session-item-meta">
                    <span className={`badge badge-${st.tone}`}>{st.label}</span>
                    <span className="mono">
                      {s.loopCount}/{s.maxLoops} · {s.adapterMode.toUpperCase()}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Session Roles & Safety Settings */}
      {activeSession && (
        <section className="sidebar-section">
          <h2 className="section-title">현재 세션 역할 &amp; 안전 설정</h2>

          <div className="setting-row">
            <span className="setting-label">작업 폴더 (cwd)</span>
            <div className="cwd-pill" title={activeSession.cwd}>
              {activeSession.cwd}
            </div>
          </div>

          <div className="setting-row">
            <label htmlFor="setting-max-loops" className="setting-label">
              최대 자동 토스 횟수 (현재 {activeSession.loopCount}회)
            </label>
            <input
              id="setting-max-loops"
              type="number"
              className="input"
              min={1}
              max={50}
              value={activeSession.maxLoops}
              onChange={(e) => {
                const value = Number(e.target.value);
                if (Number.isFinite(value) && value >= 1) {
                  onUpdateSettings({ maxLoops: Math.floor(value) });
                }
              }}
            />
          </div>

          <div className="setting-grid">
            <div className="setting-row">
              <label htmlFor="setting-role-planner" className="setting-label">
                기획자
              </label>
              <select
                id="setting-role-planner"
                className="select"
                value={activeSession.roles.planner}
                onChange={(e) =>
                  onUpdateSettings({
                    roles: { ...activeSession.roles, planner: e.target.value as AgentId },
                  })
                }
              >
                {AGENT_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {AGENT_META[id].shortName}
                  </option>
                ))}
              </select>
            </div>

            <div className="setting-row">
              <label htmlFor="setting-role-coder" className="setting-label">
                구현자
              </label>
              <select
                id="setting-role-coder"
                className="select"
                value={activeSession.roles.coder}
                onChange={(e) =>
                  onUpdateSettings({
                    roles: { ...activeSession.roles, coder: e.target.value as AgentId },
                  })
                }
              >
                {AGENT_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {AGENT_META[id].shortName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="setting-row">
            <label htmlFor="setting-role-reviewer" className="setting-label">
              검수자
            </label>
            <select
              id="setting-role-reviewer"
              className="select"
              value={activeSession.roles.reviewer}
              onChange={(e) =>
                onUpdateSettings({
                  roles: { ...activeSession.roles, reviewer: e.target.value as AgentId },
                })
              }
            >
              {AGENT_ORDER.map((id) => (
                <option key={id} value={id}>
                  {AGENT_META[id].shortName}
                </option>
              ))}
            </select>
          </div>
        </section>
      )}
    </aside>
  );
}
