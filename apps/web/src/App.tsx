import { useCallback, useEffect, useState } from 'react';
import type {
  AdapterMode,
  AgentId,
  CreateSessionRequest,
  DoctorReport,
  GitDiffSnapshot,
  Session,
  SessionMessage,
  SessionStreamEvent,
  UpdateSessionSettingsRequest,
  UserInterventionRequest,
} from '@great-ai/shared';
import {
  approveHandoff,
  createSession,
  fetchDoctor,
  getSession,
  interveneSession,
  listSessions,
  openSessionStream,
  pauseSession,
  startSession,
  updateSettings,
} from './api/client';
import { AGENT_META } from './components/agentMeta';
import ChatRoom, { type LiveStreamState } from './components/ChatRoom';
import LeftSidebar from './components/LeftSidebar';
import NewSessionModal from './components/NewSessionModal';
import RightInspector, { type TerminalLogEntry } from './components/RightInspector';

type ThemeMode = 'light' | 'dark';
type MobileTab = 'left' | 'center' | 'right';

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [mobileTab, setMobileTab] = useState<MobileTab>('center');

  // Doctor state
  const [doctorMode, setDoctorMode] = useState<AdapterMode>('mock');
  const [doctor, setDoctor] = useState<DoctorReport | null>(null);
  const [doctorLoading, setDoctorLoading] = useState(false);

  // Sessions state
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [latestDiff, setLatestDiff] = useState<GitDiffSnapshot | undefined>(undefined);
  const [liveStream, setLiveStream] = useState<LiveStreamState | null>(null);
  const [liveLogs, setLiveLogs] = useState<TerminalLogEntry[]>([]);

  const [busy, setBusy] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  // Sync theme attribute on documentElement
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const loadDoctor = useCallback(async (mode: AdapterMode) => {
    setDoctorLoading(true);
    try {
      const report = await fetchDoctor(mode);
      setDoctor(report);
    } catch {
      setDoctor(null);
    } finally {
      setDoctorLoading(false);
    }
  }, []);

  const refreshSessions = useCallback(async () => {
    try {
      const list = await listSessions();
      setSessions(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    void loadDoctor(doctorMode);
  }, [doctorMode, loadDoctor]);

  useEffect(() => {
    void refreshSessions().then((list) => {
      if (list.length > 0) {
        setSelectedSessionId((prev) => prev ?? list[0].id);
      }
    });
  }, [refreshSessions]);

  const upsertSessionInList = useCallback((updated: Session) => {
    setSessions((prev) => {
      const exists = prev.some((s) => s.id === updated.id);
      if (!exists) return [updated, ...prev];
      const next = prev.map((s) => (s.id === updated.id ? updated : s));
      return next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    });
  }, []);

  const handleStreamEvent = useCallback(
    (event: SessionStreamEvent) => {
      switch (event.type) {
        case 'session_snapshot':
          setActiveSession(event.detail.session);
          setMessages(event.detail.messages);
          setLatestDiff(event.detail.latestDiff);
          setLiveStream(null);
          setLiveLogs([]);
          upsertSessionInList(event.detail.session);
          break;
        case 'session_updated':
          setActiveSession(event.session);
          upsertSessionInList(event.session);
          if (event.session.status !== 'running') {
            setLiveStream(null);
          }
          break;
        case 'message_added':
          setMessages((prev) => {
            if (prev.some((m) => m.id === event.message.id)) return prev;
            return [...prev, event.message];
          });
          setLiveStream(null);
          break;
        case 'agent_event': {
          const ev = event.event;
          if (ev.type === 'start') {
            const cmdLine = `${ev.command} ${ev.args[0] ?? ''}`.trim();
            setLiveStream({
              agent: ev.agent,
              command: cmdLine,
              stdout: '',
              stderr: '',
            });
          } else if (ev.type === 'stdout') {
            setLiveStream((prev) =>
              prev && prev.agent === ev.agent
                ? { ...prev, stdout: prev.stdout + ev.chunk }
                : { agent: ev.agent, command: '', stdout: ev.chunk, stderr: '' },
            );
          } else if (ev.type === 'stderr') {
            setLiveStream((prev) =>
              prev && prev.agent === ev.agent
                ? { ...prev, stderr: prev.stderr + ev.chunk }
                : { agent: ev.agent, command: '', stdout: '', stderr: ev.chunk },
            );
            setLiveLogs((prev) => [
              ...prev,
              {
                id: `stderr-${ev.timestamp}-${prev.length}`,
                timestamp: ev.timestamp,
                command: 'stderr',
                agent: AGENT_META[ev.agent].shortName,
                note: ev.chunk.trim(),
                isError: true,
              },
            ]);
          } else if (ev.type === 'exit') {
            setLiveStream(null);
          }
          break;
        }
        case 'diff_updated':
          setLatestDiff(event.diff);
          break;
        case 'approval_required':
          setLiveStream(null);
          break;
        case 'error':
          setLiveStream(null);
          setGlobalError(event.message);
          break;
      }
    },
    [upsertSessionInList],
  );

  // Load selected session immediately via REST and subscribe to live SSE stream
  useEffect(() => {
    if (!selectedSessionId) {
      setActiveSession(null);
      setMessages([]);
      setLatestDiff(undefined);
      setLiveStream(null);
      setLiveLogs([]);
      return;
    }

    let cancelled = false;
    void getSession(selectedSessionId)
      .then((detail) => {
        if (cancelled) return;
        setActiveSession(detail.session);
        setMessages(detail.messages);
        setLatestDiff(detail.latestDiff);
        upsertSessionInList(detail.session);
      })
      .catch(() => {
        // Ignore transient fetch errors; SSE snapshot may still arrive.
      });

    const close = openSessionStream(selectedSessionId, handleStreamEvent);
    return () => {
      cancelled = true;
      close();
    };
  }, [selectedSessionId, handleStreamEvent, upsertSessionInList]);

  const handleCreateSession = async (req: CreateSessionRequest) => {
    setBusy(true);
    setGlobalError(null);
    try {
      const detail = await createSession(req);
      setDoctorMode(detail.session.adapterMode);
      upsertSessionInList(detail.session);
      setActiveSession(detail.session);
      setMessages(detail.messages);
      setLatestDiff(detail.latestDiff);
      setLiveStream(null);
      setLiveLogs([]);
      setSelectedSessionId(detail.session.id);
      setMobileTab('center');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '세션 생성 실패');
      throw err;
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    if (!selectedSessionId) return;
    setBusy(true);
    setGlobalError(null);
    try {
      const updated = await startSession(selectedSessionId);
      setActiveSession(updated);
      upsertSessionInList(updated);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '실행 시작 실패');
    } finally {
      setBusy(false);
    }
  };

  const handlePause = async () => {
    if (!selectedSessionId) return;
    setBusy(true);
    setGlobalError(null);
    try {
      const updated = await pauseSession(selectedSessionId);
      setActiveSession(updated);
      upsertSessionInList(updated);
      setLiveStream(null);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '일시정지 실패');
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (body: { target?: AgentId; instruction?: string }) => {
    if (!selectedSessionId) return;
    setBusy(true);
    setGlobalError(null);
    try {
      const updated = await approveHandoff(selectedSessionId, body);
      setActiveSession(updated);
      upsertSessionInList(updated);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '승인 처리 실패');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateSettings = async (patch: UpdateSessionSettingsRequest) => {
    if (!selectedSessionId) return;
    setGlobalError(null);
    try {
      const updated = await updateSettings(selectedSessionId, patch);
      setActiveSession(updated);
      upsertSessionInList(updated);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '설정 변경 실패');
    }
  };

  const handleIntervene = async (req: UserInterventionRequest) => {
    if (!selectedSessionId) return;
    setBusy(true);
    setGlobalError(null);
    try {
      const detail = await interveneSession(selectedSessionId, req);
      setActiveSession(detail.session);
      setMessages(detail.messages);
      upsertSessionInList(detail.session);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '추가 지시 전송 실패');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-mark">G</div>
          <div className="brand-text">
            <h1 className="brand-title">GreatAI</h1>
            <span className="brand-subtitle">로컬 CLI 전용 · API 키 없음</span>
          </div>
        </div>

        <div className="topbar-actions">
          <button
            id="btn-new-session"
            type="button"
            className="btn btn-primary"
            onClick={() => setModalOpen(true)}
          >
            + 새 세션
          </button>
          <button
            id="btn-toggle-theme"
            type="button"
            className="btn"
            onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
          >
            {theme === 'light' ? '다크 모드' : '라이트 모드'}
          </button>
        </div>
      </header>

      {/* Mobile/Tablet Tab Bar */}
      <nav className="mobile-tabs" aria-label="패널 전환">
        <button
          id="mobile-tab-left"
          type="button"
          className={`mobile-tab ${mobileTab === 'left' ? 'active' : ''}`}
          onClick={() => setMobileTab('left')}
        >
          세션·CLI
        </button>
        <button
          id="mobile-tab-center"
          type="button"
          className={`mobile-tab ${mobileTab === 'center' ? 'active' : ''}`}
          onClick={() => setMobileTab('center')}
        >
          공유 채팅방
        </button>
        <button
          id="mobile-tab-right"
          type="button"
          className={`mobile-tab ${mobileTab === 'right' ? 'active' : ''}`}
          onClick={() => setMobileTab('right')}
        >
          Diff·로그
        </button>
      </nav>

      {globalError && (
        <div className="status-banner error">
          <span>{globalError}</span>
          <button type="button" className="btn btn-sm" onClick={() => setGlobalError(null)}>
            닫기
          </button>
        </div>
      )}

      <main className="workspace">
        <LeftSidebar
          visibleOnMobile={mobileTab === 'left'}
          doctorMode={doctorMode}
          onChangeDoctorMode={setDoctorMode}
          doctor={doctor}
          doctorLoading={doctorLoading}
          onRefreshDoctor={() => void loadDoctor(doctorMode)}
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          activeSession={activeSession}
          onSelectSession={(id) => {
            setSelectedSessionId(id);
            setMobileTab('center');
          }}
          onOpenNewSession={() => setModalOpen(true)}
          onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
        />

        <ChatRoom
          visibleOnMobile={mobileTab === 'center'}
          session={activeSession}
          messages={messages}
          liveStream={liveStream}
          busy={busy}
          onQuickStart={handleCreateSession}
          onStart={handleStart}
          onPause={handlePause}
          onApprove={handleApprove}
          onUpdateSettings={handleUpdateSettings}
          onIntervene={handleIntervene}
        />

        <RightInspector
          visibleOnMobile={mobileTab === 'right'}
          latestDiff={latestDiff}
          messages={messages}
          liveLogs={liveLogs}
        />
      </main>

      <NewSessionModal
        open={modalOpen}
        busy={busy}
        onClose={() => setModalOpen(false)}
        onCreate={handleCreateSession}
      />
    </div>
  );
}
