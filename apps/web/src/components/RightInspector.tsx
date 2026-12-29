import { useState } from 'react';
import type { GitDiffSnapshot, SessionMessage } from '@great-ai/shared';
import { AGENT_META, formatTime } from './agentMeta';

export interface TerminalLogEntry {
  id: string;
  timestamp: string;
  command: string;
  agent: string;
  exitCode?: number | null;
  durationMs?: number;
  note: string;
  isError?: boolean;
}

interface RightInspectorProps {
  visibleOnMobile: boolean;
  latestDiff?: GitDiffSnapshot;
  messages: SessionMessage[];
  liveLogs: TerminalLogEntry[];
}

const FILE_STATUS_LABEL: Record<string, string> = {
  added: '추가',
  modified: '수정',
  deleted: '삭제',
  renamed: '이동',
  untracked: '신규',
};

export default function RightInspector({
  visibleOnMobile,
  latestDiff,
  messages,
  liveLogs,
}: RightInspectorProps) {
  const [activeTab, setActiveTab] = useState<'diff' | 'logs'>('diff');

  const messageLogs: TerminalLogEntry[] = messages
    .filter((m) => Boolean(m.cliCommand))
    .map((m) => ({
      id: `msg-${m.id}`,
      timestamp: m.createdAt,
      command: m.cliCommand!,
      agent: AGENT_META[m.sender]?.shortName ?? m.sender,
      exitCode: m.exitCode,
      durationMs: m.durationMs,
      note: m.handoff?.summary ?? `${m.roleTag} 출력 완료`,
      isError: m.exitCode !== undefined && m.exitCode !== null && m.exitCode !== 0,
    }));

  const allLogs = [...messageLogs, ...liveLogs];
  const fileCount = latestDiff?.files.length ?? 0;

  return (
    <aside className={`col-right ${visibleOnMobile ? 'mobile-visible' : ''}`}>
      <div className="inspector-tabs" role="tablist">
        <button
          id="tab-inspector-diff"
          type="button"
          role="tab"
          aria-selected={activeTab === 'diff'}
          className={`inspector-tab ${activeTab === 'diff' ? 'active' : ''}`}
          onClick={() => setActiveTab('diff')}
        >
          변경 파일 (Git Diff)
          <span className="inspector-count">{fileCount}</span>
        </button>

        <button
          id="tab-inspector-logs"
          type="button"
          role="tab"
          aria-selected={activeTab === 'logs'}
          className={`inspector-tab ${activeTab === 'logs' ? 'active' : ''}`}
          onClick={() => setActiveTab('logs')}
        >
          CLI 터미널 로그
          <span className="inspector-count">{allLogs.length}</span>
        </button>
      </div>

      <div className="inspector-body">
        {activeTab === 'diff' ? (
          !latestDiff ? (
            <div className="inspector-empty">
              구현자 에이전트(Antigravity) 실행이 완료되면
              <br />
              작업 폴더의 Git 변경 내역이 이곳에 표시됩니다.
            </div>
          ) : !latestDiff.isGitRepo ? (
            <div className="inspector-empty">
              <strong>{latestDiff.summary}</strong>
              <br />
              <span className="mono">{latestDiff.cwd}</span>
            </div>
          ) : (
            <>
              <div className="diff-meta">
                <div className="diff-summary">{latestDiff.summary}</div>
                <div className="cwd-pill" title={latestDiff.cwd}>
                  {latestDiff.cwd}
                </div>
                {latestDiff.files.length > 0 && (
                  <div className="diff-files">
                    {latestDiff.files.map((file) => (
                      <span key={`${file.status}-${file.path}`} className="diff-file-chip">
                        {file.path}
                        <span className="diff-file-status">
                          {FILE_STATUS_LABEL[file.status] ?? file.status}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {latestDiff.diffText.trim().length > 0 ? (
                <div className="diff-viewer">
                  {latestDiff.diffText.split(/\r?\n/).map((line, idx) => {
                    let cls = 'diff-line';
                    if (line.startsWith('@@')) cls += ' hunk';
                    else if (line.startsWith('+') && !line.startsWith('+++')) cls += ' add';
                    else if (line.startsWith('-') && !line.startsWith('---')) cls += ' del';
                    return (
                      <div key={idx} className={cls}>
                        {line || ' '}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="inspector-empty">텍스트 diff 내용이 없습니다.</div>
              )}
            </>
          )
        ) : allLogs.length === 0 ? (
          <div className="inspector-empty">
            실행된 CLI 명령 내역과 종료 코드가
            <br />
            실시간으로 이곳에 기록됩니다.
          </div>
        ) : (
          allLogs.map((entry) => (
            <div key={entry.id} className="log-item">
              <div className="log-item-head">
                <span className="badge badge-neutral">{entry.agent}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                  {formatTime(entry.timestamp)}
                  {entry.durationMs !== undefined ? ` · ${entry.durationMs}ms` : ''}
                </span>
                {entry.exitCode !== undefined && entry.exitCode !== null && (
                  <span className={`badge ${entry.exitCode === 0 ? 'badge-success' : 'badge-error'}`}>
                    exit {entry.exitCode}
                  </span>
                )}
              </div>
              <div className="log-cmd">$ {entry.command}</div>
              <div className="log-note" style={entry.isError ? { color: 'var(--status-error)' } : undefined}>
                {entry.note}
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
