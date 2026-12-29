import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
import type {
  AdapterMode,
  AgentId,
  GitDiffSnapshot,
  HandoffPayload,
  MessageRoleTag,
  MessageSender,
  PendingHandoff,
  PipelineRoles,
  Session,
  SessionDetail,
  SessionMessage,
  SessionMode,
  SessionStatus,
} from '@great-ai/shared';

interface SessionRow {
  id: string;
  title: string;
  goal: string;
  cwd: string;
  adapter_mode: string;
  execution_mode: string;
  roles_json: string;
  max_loops: number;
  loop_count: number;
  status: string;
  active_agent: string | null;
  pending_handoff_json: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  session_id: string;
  turn_index: number;
  sender: string;
  role_tag: string;
  content: string;
  cli_command: string | null;
  exit_code: number | null;
  duration_ms: number | null;
  handoff_json: string | null;
  handoff_source: string | null;
  diff_snapshot_json: string | null;
  created_at: string;
}

export interface CreateSessionRecordInput {
  title: string;
  goal: string;
  cwd: string;
  adapterMode: AdapterMode;
  executionMode: SessionMode;
  roles: PipelineRoles;
  maxLoops: number;
  status?: SessionStatus;
}

export interface UpdateSessionPatch {
  title?: string;
  executionMode?: SessionMode;
  roles?: PipelineRoles;
  maxLoops?: number;
  loopCount?: number;
  status?: SessionStatus;
  activeAgent?: AgentId | null;
  pendingHandoff?: PendingHandoff | null;
  lastError?: string | null;
}

export interface AddMessageInput {
  sessionId: string;
  sender: MessageSender;
  roleTag: MessageRoleTag;
  content: string;
  cliCommand?: string;
  exitCode?: number | null;
  durationMs?: number;
  handoff?: HandoffPayload;
  handoffSource?: 'json_block' | 'fallback';
  diffSnapshot?: GitDiffSnapshot;
}

function rowToSession(row: SessionRow): Session {
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
    cwd: row.cwd,
    adapterMode: row.adapter_mode as AdapterMode,
    executionMode: row.execution_mode as SessionMode,
    roles: JSON.parse(row.roles_json) as PipelineRoles,
    maxLoops: row.max_loops,
    loopCount: row.loop_count,
    status: row.status as SessionStatus,
    activeAgent: (row.active_agent as AgentId | null) ?? undefined,
    pendingHandoff: row.pending_handoff_json
      ? (JSON.parse(row.pending_handoff_json) as PendingHandoff)
      : undefined,
    lastError: row.last_error ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToMessage(row: MessageRow): SessionMessage {
  return {
    id: row.id,
    sessionId: row.session_id,
    turnIndex: row.turn_index,
    sender: row.sender as MessageSender,
    roleTag: row.role_tag as MessageRoleTag,
    content: row.content,
    cliCommand: row.cli_command ?? undefined,
    exitCode: row.exit_code,
    durationMs: row.duration_ms ?? undefined,
    handoff: row.handoff_json ? (JSON.parse(row.handoff_json) as HandoffPayload) : undefined,
    handoffSource: (row.handoff_source as 'json_block' | 'fallback' | null) ?? undefined,
    diffSnapshot: row.diff_snapshot_json
      ? (JSON.parse(row.diff_snapshot_json) as GitDiffSnapshot)
      : undefined,
    createdAt: row.created_at,
  };
}

export class SessionStore {
  private readonly db: DatabaseSyncType;

  constructor(dbPath: string = ':memory:') {
    if (dbPath !== ':memory:') {
      mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        goal TEXT NOT NULL,
        cwd TEXT NOT NULL,
        adapter_mode TEXT NOT NULL,
        execution_mode TEXT NOT NULL,
        roles_json TEXT NOT NULL,
        max_loops INTEGER NOT NULL,
        loop_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        active_agent TEXT,
        pending_handoff_json TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        turn_index INTEGER NOT NULL,
        sender TEXT NOT NULL,
        role_tag TEXT NOT NULL,
        content TEXT NOT NULL,
        cli_command TEXT,
        exit_code INTEGER,
        duration_ms INTEGER,
        handoff_json TEXT,
        handoff_source TEXT,
        diff_snapshot_json TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_session_turn
        ON messages (session_id, turn_index);
    `);
  }

  createSession(input: CreateSessionRecordInput): Session {
    const id = randomUUID();
    const now = new Date().toISOString();
    const status = input.status ?? 'idle';

    this.db
      .prepare(
        `INSERT INTO sessions (
          id, title, goal, cwd, adapter_mode, execution_mode, roles_json,
          max_loops, loop_count, status, active_agent, pending_handoff_json,
          last_error, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, NULL, NULL, ?, ?)`,
      )
      .run(
        id,
        input.title,
        input.goal,
        input.cwd,
        input.adapterMode,
        input.executionMode,
        JSON.stringify(input.roles),
        input.maxLoops,
        status,
        now,
        now,
      );

    return this.getSession(id)!;
  }

  getSession(sessionId: string): Session | null {
    const row = this.db
      .prepare('SELECT * FROM sessions WHERE id = ?')
      .get(sessionId) as SessionRow | undefined;
    return row ? rowToSession(row) : null;
  }

  listSessions(): Session[] {
    const rows = this.db
      .prepare('SELECT * FROM sessions ORDER BY updated_at DESC')
      .all() as unknown as SessionRow[];
    return rows.map(rowToSession);
  }

  updateSession(sessionId: string, patch: UpdateSessionPatch): Session {
    const current = this.getSession(sessionId);
    if (!current) {
      throw new Error(`세션을 찾을 수 없습니다: ${sessionId}`);
    }

    const updatedAt = new Date().toISOString();
    const title = patch.title ?? current.title;
    const executionMode = patch.executionMode ?? current.executionMode;
    const roles = patch.roles ?? current.roles;
    const maxLoops = patch.maxLoops ?? current.maxLoops;
    const loopCount = patch.loopCount ?? current.loopCount;
    const status = patch.status ?? current.status;
    const activeAgent =
      patch.activeAgent === undefined ? (current.activeAgent ?? null) : patch.activeAgent;
    const pendingHandoff =
      patch.pendingHandoff === undefined
        ? (current.pendingHandoff ?? null)
        : patch.pendingHandoff;
    const lastError =
      patch.lastError === undefined ? (current.lastError ?? null) : patch.lastError;

    this.db
      .prepare(
        `UPDATE sessions SET
          title = ?,
          execution_mode = ?,
          roles_json = ?,
          max_loops = ?,
          loop_count = ?,
          status = ?,
          active_agent = ?,
          pending_handoff_json = ?,
          last_error = ?,
          updated_at = ?
        WHERE id = ?`,
      )
      .run(
        title,
        executionMode,
        JSON.stringify(roles),
        maxLoops,
        loopCount,
        status,
        activeAgent,
        pendingHandoff ? JSON.stringify(pendingHandoff) : null,
        lastError,
        updatedAt,
        sessionId,
      );

    return this.getSession(sessionId)!;
  }

  addMessage(input: AddMessageInput): SessionMessage {
    const id = randomUUID();
    const now = new Date().toISOString();

    const maxRow = this.db
      .prepare('SELECT COALESCE(MAX(turn_index), -1) AS max_turn FROM messages WHERE session_id = ?')
      .get(input.sessionId) as { max_turn: number };
    const turnIndex = (maxRow?.max_turn ?? -1) + 1;

    this.db
      .prepare(
        `INSERT INTO messages (
          id, session_id, turn_index, sender, role_tag, content,
          cli_command, exit_code, duration_ms, handoff_json,
          handoff_source, diff_snapshot_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sessionId,
        turnIndex,
        input.sender,
        input.roleTag,
        input.content,
        input.cliCommand ?? null,
        input.exitCode === undefined ? null : input.exitCode,
        input.durationMs ?? null,
        input.handoff ? JSON.stringify(input.handoff) : null,
        input.handoffSource ?? null,
        input.diffSnapshot ? JSON.stringify(input.diffSnapshot) : null,
        now,
      );

    this.db
      .prepare('UPDATE sessions SET updated_at = ? WHERE id = ?')
      .run(now, input.sessionId);

    const row = this.db
      .prepare('SELECT * FROM messages WHERE id = ?')
      .get(id) as unknown as MessageRow;
    return rowToMessage(row);
  }

  getMessages(sessionId: string): SessionMessage[] {
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY turn_index ASC')
      .all(sessionId) as unknown as MessageRow[];
    return rows.map(rowToMessage);
  }

  getSessionDetail(sessionId: string): SessionDetail | null {
    const session = this.getSession(sessionId);
    if (!session) return null;
    const messages = this.getMessages(sessionId);
    let latestDiff: GitDiffSnapshot | undefined;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].diffSnapshot) {
        latestDiff = messages[i].diffSnapshot;
        break;
      }
    }
    return { session, messages, latestDiff };
  }

  close(): void {
    this.db.close();
  }
}
