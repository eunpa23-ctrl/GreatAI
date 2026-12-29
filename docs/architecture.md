# GreatAI 아키텍처 문서

GreatAI는 **API 키 없이 로컬 구독 CLI(`codex`, `agy`, `claude`)를 오케스트레이션**하여 한 화면에서 자동 협업을 수행하는 TypeScript 풀스택 모노레포입니다.

## 1. 시스템 구조

```text
┌────────────────────────────────────────────────────────────────────┐
│                apps/web (React + Vite + Vanilla CSS)               │
│  LeftSidebar (진단·세션·역할) │ ChatRoom (공유창·승인·개입) │ Inspector │
└───────────────────────────────▲────────────────────────────────────┘
                                │ REST + SSE (/api/sessions/:id/stream)
┌───────────────────────────────▼────────────────────────────────────┐
│                  apps/server (Node.js 22 + Fastify)                │
│  ┌──────────────┐  ┌──────────────────┐  ┌────────────────────┐    │
│  │ RelayEngine  │  │ handoffParser.ts │  │ gitDiff.ts         │    │
│  │ (상태 머신)   │  │ promptBuilder.ts │  │ (spawn git 안전)   │    │
│  └──────┬───────┘  └──────────────────┘  └────────────────────┘    │
│         │                                                          │
│  ┌──────▼──────────────────────────────────────────────────────┐   │
│  │ Unified CLI Adapter Layer (apps/server/src/adapters/)       │   │
│  │  • CodexAdapter  (codex exec --skip-git-repo-check -s ...)  │   │
│  │  • AgyAdapter    (agy -p ...)                               │   │
│  │  • ClaudeAdapter (claude -p --output-format text ...)       │   │
│  │  • MockAdapter   (5단계 풀 루프 테스트/시연용)               │   │
│  └─────────────────────────────────────────────────────────────┘   │
└───────────────────────────────┬────────────────────────────────────┘
                                │
┌───────────────────────────────▼────────────────────────────────────┐
│       로컬 프로젝트 폴더 (Git)  +  SQLite (node:sqlite 내장)         │
└────────────────────────────────────────────────────────────────────┘
```

### 패키지 구성
- `packages/shared` (`@great-ai/shared`): 공용 타입 및 `WORKFLOW_PRESETS`
- `apps/server` (`@great-ai/server`): Fastify REST/SSE API, `RelayEngine`, CLI 어댑터, `SessionStore`
- `apps/web` (`@great-ai/web`): 3단 협업 스튜디오 웹 대시보드

---

## 2. CLI 어댑터 호출 규칙 및 샌드박스 정책

모든 어댑터는 셸 인젝션을 피하기 위해 `node:child_process` `spawn` 배열 인자 방식을 사용합니다(Windows `.cmd`/`.bat` 래퍼에 한해 안전하게 `shell: true` 처리).

| 에이전트 | 기본 호출 명령어 | 역할별 기본 정책 / 비고 |
| :--- | :--- | :--- |
| **Codex CLI** (`codex`) | `codex exec --skip-git-repo-check -s <sandbox> <prompt>` | `coder` 역할은 `workspace-write`, `planner`/`reviewer` 역할은 `read-only` 적용 (`GREAT_AI_CODEX_EXTRA_ARGS`로 덮어쓰기 가능) |
| **Antigravity** (`agy`) | `agy -p <prompt>` | 공식 헤드리스 `-p` 플래그 사용 (인자 없이 `agy`만 호출하면 TUI가 열림) |
| **Claude Code** (`claude`) | `claude -p --output-format text <prompt>` | 비대화형 텍스트 출력 (`GREAT_AI_CLAUDE_EXTRA_ARGS`로 `--output-format` 등 변경 가능) |
| **Mock** (`mock:*`) | 인메모리 스트리밍 | `codex → agy(1차) → claude(피드백) → agy(수정) → claude(승인)` 5단계 풀 루프 시뮬레이션 |

---

## 3. 핸드오프 프로토콜 및 폴백 규칙

오케스트레이터는 매 턴 `promptBuilder.ts`를 통해 `[원래 목표] + [최근 6개 메시지 요약] + [최신 git diff 발췌] + [현재 지시사항]`을 압축 전달하고, 응답 끝에 아래 JSON 블록을 요구합니다.

```json
{
  "next": "codex | agy | claude | user | done",
  "status": "continue | done | needs_user",
  "summary": "이번 단계 결과 한 줄 요약",
  "instruction": "다음 담당자에게 전달할 구체적 지시문"
}
```

### 파싱 & 폴백 (`handoffParser.ts`)
1. 마지막 펜스 코드 블록(```` ```json ... ``` ````)부터 역순으로 유효한 JSON 탐색 (없으면 끝부분 raw JSON 객체 확인)
2. 별칭 정규화: `antigravity`→`agy`, `claude-code`/`claude_code`→`claude`, `gpt`/`openai`→`codex`
3. JSON 누락/파손 시 역할 기반 폴백:
   - `planner` → `coder` (`continue`)
   - `coder` → `reviewer` (`continue`)
   - `reviewer` → `최종 승인`/`APPROVED`/`LGTM`이면 `done`, `수정`/`버그`/`이슈` 등 키워드가 있으면 `coder`, 모호하면 `user` (`needs_user`)

---

## 4. REST & SSE API 명세

| 메서드 | 경로 | 설명 |
| :--- | :--- | :--- |
| `GET` | `/api/health` | 서버 생존 확인 |
| `GET` | `/api/doctor?mode=cli\|mock` | 로컬 CLI 설치·버전·경로 진단 |
| `GET` | `/api/presets` | 공용 워크플로우 프리셋 목록 반환 |
| `POST` | `/api/adapters/run` | 단일 어댑터 비스트리밍 실행 |
| `POST` | `/api/adapters/stream` | 단일 어댑터 SSE 스트리밍 실행 |
| `GET` | `/api/sessions` | 저장된 세션 목록 조회 |
| `POST` | `/api/sessions` | 새 협업 세션 생성 (기본 `autoStart: true`) |
| `GET` | `/api/sessions/:id` | 세션 상세(메시지 + 최신 Diff) 조회 |
| `POST` | `/api/sessions/:id/start` | 대기/일시정지/실패 세션 실행 시작 |
| `POST` | `/api/sessions/:id/approve` | 승인 대기(`waiting_approval`) 핸드오프 승인 및 재개 |
| `POST` | `/api/sessions/:id/pause` | 실행 중 프로세스 중단(`AbortSignal`) 및 일시정지 |
| `PATCH` | `/api/sessions/:id/settings` | `executionMode`, `maxLoops`, `roles` 실시간 변경 |
| `POST` | `/api/sessions/:id/intervene` | 사용자 중간 개입 지시 추가 및 대상 에이전트 라우팅 |
| `GET` | `/api/sessions/:id/stream` | 세션 실시간 SSE 스트림 (`session_snapshot`, `session_updated`, `message_added`, `agent_event`, `diff_updated`, `approval_required`, `error`) |

---

## 5. SQLite 스키마 (`node:sqlite`)

별도 네이티브 바이너리 없이 Node.js 22 내장 `node:sqlite`를 사용합니다.

- **`sessions`**: `id`, `title`, `goal`, `cwd`, `adapter_mode`, `execution_mode`, `roles_json`, `max_loops`, `loop_count`, `status`, `active_agent`, `pending_handoff_json`, `last_error`, `created_at`, `updated_at`
- **`messages`**: `id`, `session_id`, `turn_index`, `sender`, `role_tag`, `content`, `cli_command`, `exit_code`, `duration_ms`, `handoff_json`, `handoff_source`, `diff_snapshot_json`, `created_at`
- 인덱스: `idx_messages_session_turn (session_id, turn_index)`
