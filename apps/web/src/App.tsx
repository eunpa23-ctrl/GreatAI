import { useEffect, useState } from 'react';
import type { AdapterMode, DoctorReport } from '@great-ai/shared';

export default function App() {
  const [mode, setMode] = useState<AdapterMode>('cli');
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchDoctor = async (targetMode: AdapterMode) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/doctor?mode=${targetMode}`);
      if (!res.ok) {
        throw new Error(`서버 응답 오류 (HTTP ${res.status})`);
      }
      const data: DoctorReport = await res.json();
      setReport(data);
    } catch (err) {
      setReport(null);
      setError(err instanceof Error ? err.message : '알 수 없는 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchDoctor(mode);
  }, [mode]);

  return (
    <main style={{ maxWidth: 840, margin: '0 auto', padding: '32px 20px', fontFamily: 'system-ui, sans-serif' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24 }}>GreatAI — Phase 1 CLI 진단</h1>
          <p style={{ margin: '6px 0 0', color: '#555', fontSize: 14 }}>
            API 키 없이 로컬 구독 CLI(Codex · Antigravity · Claude Code) 연결 상태를 확인합니다.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setMode('cli')}
            style={{
              padding: '6px 12px',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              background: mode === 'cli' ? '#0f172a' : '#fff',
              color: mode === 'cli' ? '#fff' : '#0f172a',
              cursor: 'pointer',
            }}
          >
            실제 CLI (cli)
          </button>
          <button
            type="button"
            onClick={() => setMode('mock')}
            style={{
              padding: '6px 12px',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              background: mode === 'mock' ? '#0f172a' : '#fff',
              color: mode === 'mock' ? '#fff' : '#0f172a',
              cursor: 'pointer',
            }}
          >
            테스트 모드 (mock)
          </button>
          <button
            type="button"
            onClick={() => void fetchDoctor(mode)}
            style={{
              padding: '6px 12px',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              background: '#f8fafc',
              cursor: 'pointer',
            }}
          >
            새로고침
          </button>
        </div>
      </header>

      <section style={{ marginTop: 24 }}>
        {loading && <p>CLI 연결 상태를 확인하는 중...</p>}
        {error && (
          <div style={{ padding: 14, borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b' }}>
            진단 정보를 불러오지 못했습니다: {error}
          </div>
        )}
        {!loading && !error && report && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ fontSize: 13, color: '#475569' }}>
              확인 시각: {new Date(report.checkedAt).toLocaleString('ko-KR')} · 모드: <strong>{report.mode}</strong> · 전체 준비 여부:{' '}
              <strong>{report.allReady ? '준비 완료' : '일부 미설치'}</strong>
            </div>
            {report.agents.map((agent) => (
              <div
                key={agent.id}
                style={{
                  padding: 16,
                  borderRadius: 10,
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong>
                    {agent.name} <code style={{ fontSize: 12, color: '#475569' }}>({agent.command})</code>
                  </strong>
                  <span style={{ fontSize: 13, fontWeight: 600, color: agent.installed ? '#15803d' : '#b91c1c' }}>
                    {agent.installed ? '설치됨' : '미설치'}
                  </span>
                </div>
                <p style={{ margin: '8px 0 0', fontSize: 13, color: '#334155' }}>{agent.message}</p>
                {(agent.version || agent.resolvedPath) && (
                  <p style={{ margin: '6px 0 0', fontSize: 12, color: '#64748b', fontFamily: 'monospace' }}>
                    {agent.version ? `버전: ${agent.version}` : ''}
                    {agent.version && agent.resolvedPath ? ' · ' : ''}
                    {agent.resolvedPath ? `경로: ${agent.resolvedPath}` : ''}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
