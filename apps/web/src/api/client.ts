import type {
  AdapterMode,
  AgentId,
  CreateSessionRequest,
  DoctorReport,
  Session,
  SessionDetail,
  SessionStreamEvent,
  UpdateSessionSettingsRequest,
  UserInterventionRequest,
} from '@great-ai/shared';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  if (!res.ok) {
    let message = `요청 실패 (HTTP ${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) {
        message = errBody.error;
      }
    } catch {
      // Fallback to HTTP status message.
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export function fetchDoctor(mode: AdapterMode): Promise<DoctorReport> {
  return requestJson<DoctorReport>(`/api/doctor?mode=${mode}`);
}

export function listSessions(): Promise<Session[]> {
  return requestJson<Session[]>('/api/sessions');
}

export function createSession(req: CreateSessionRequest): Promise<SessionDetail> {
  return requestJson<SessionDetail>('/api/sessions', {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export function getSession(id: string): Promise<SessionDetail> {
  return requestJson<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}`);
}

export function startSession(id: string): Promise<Session> {
  return requestJson<Session>(`/api/sessions/${encodeURIComponent(id)}/start`, {
    method: 'POST',
  });
}

export function approveHandoff(
  id: string,
  body?: { target?: AgentId; instruction?: string },
): Promise<Session> {
  return requestJson<Session>(`/api/sessions/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
  });
}

export function pauseSession(id: string): Promise<Session> {
  return requestJson<Session>(`/api/sessions/${encodeURIComponent(id)}/pause`, {
    method: 'POST',
  });
}

export function updateSettings(
  id: string,
  patch: UpdateSessionSettingsRequest,
): Promise<Session> {
  return requestJson<Session>(`/api/sessions/${encodeURIComponent(id)}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function interveneSession(
  id: string,
  req: UserInterventionRequest,
): Promise<SessionDetail> {
  return requestJson<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}/intervene`, {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export function openSessionStream(
  id: string,
  onEvent: (event: SessionStreamEvent) => void,
  onError?: () => void,
): () => void {
  const source = new EventSource(`/api/sessions/${encodeURIComponent(id)}/stream`);

  source.onmessage = (ev) => {
    try {
      const parsed = JSON.parse(ev.data) as SessionStreamEvent;
      onEvent(parsed);
    } catch {
      // Ignore malformed SSE payload.
    }
  };

  source.onerror = () => {
    onError?.();
  };

  return () => {
    source.close();
  };
}
