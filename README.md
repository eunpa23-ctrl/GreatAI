# GreatAI

**API 키 없이 로컬 구독 CLI만 사용해 Codex · Antigravity · Claude Code 세 AI가 한 화면에서 자동으로 협업하는 오케스트레이터입니다.**

유튜브 자동화·영상 편집 도구나 일반 개발 작업을 할 때, 창을 옮겨 다니며 복사·붙여넣기하지 않고 한 웹 화면에서 **기획 → 구현 → 검수 → 수정 → 최종 승인** 흐름을 자동으로 주고받을 수 있습니다.

---

## 핵심 특징

- **API 키 0개 (로컬 CLI 전용)**: `codex`, `agy`, `claude` CLI를 서브프로세스로 호출해 기존 월정액 구독 로그인을 그대로 활용합니다.
- **자동 토스(Auto-Toss) 릴레이 엔진**: 한 AI의 응답이 끝나면 마지막 JSON 핸드오프 블록(누락 시 역할·문맥 폴백)을 파싱해 다음 담당자에게 자동으로 전달합니다.
- **한 화면 3단 협업 스튜디오**: 좌측(CLI 진단 · 세션 목록 · 역할/루프 설정), 중앙(공유 채팅방 · 실시간 SSE 스트리밍 · 승인 게이트 · 중간 개입), 우측(실제 `git diff` 뷰어 · CLI 터미널 로그)
- **실시간 제어 & 안전장치**: `자동 토스` ↔ `단계별 승인` 즉시 전환, 최대 자동 토스 횟수(`maxLoops`) 제한, 언제든 일시정지·중간 개입·역할 스왑 가능
- **로컬 영속성**: Node.js 22 내장 `node:sqlite`로 별도 네이티브 DB 설치 없이 세션과 메시지 이력을 자동 저장합니다.
- **Mock 테스트 모드 내장**: 세 CLI가 모두 설치되지 않은 환경에서도 `Mock 테스트` 모드로 5단계 자동 토스 흐름을 바로 체험할 수 있습니다.

---

## 사전 준비

1. **Node.js 22 이상** 및 **pnpm**
2. *(실제 CLI 연동 시)* 사용할 AI의 공식 CLI 설치 및 각 구독 로그인:
   - **Codex CLI** (`codex`): ChatGPT 구독 로그인
   - **Antigravity CLI** (`agy`): Google 계정 구독 로그인
   - **Claude Code** (`claude`): Claude 구독 로그인

> ⚠️ 실제 CLI가 설치되어 있지 않아도 웹 화면에서 **Mock 테스트** 모드를 선택하면 전체 협업 루프를 즉시 실행해 볼 수 있습니다.

---

## 원클릭 실행 방법

### macOS / Linux
```bash
git clone https://github.com/eunpa23-ctrl/GreatAI.git
cd GreatAI
chmod +x scripts/start.sh
./scripts/start.sh
```

### Windows
저장소를 클론한 뒤 `scripts\start.bat`을 더블클릭하거나 명령 프롬프트에서 실행하세요.

### 수동 실행
```bash
pnpm install
pnpm run doctor   # 로컬 CLI 설치/호출 방식 확인
pnpm dev          # 백엔드(4170) + 웹 스튜디오(5173) 동시 실행
```

브라우저에서 **`http://localhost:5173`** 을 열면 GreatAI 스튜디오 화면이 표시됩니다.

---

## 기본 워크플로우 프리셋

화면에서 프리셋을 클릭하면 목표, 권장 작업 폴더(`~/...`), 역할 배치, 최대 루프 횟수가 한 번에 채워집니다.

1. **유튜브 쇼츠 자동 컷편집 & 자막기** — `Codex → Antigravity → Claude Code` (최대 6회)
2. **유튜브 롱폼 → 하이라이트 클립 추출기** — `Claude Code → Antigravity → Codex` (최대 5회)
3. **유튜브 대본 · 후킹 제목 · 썸네일 기획 도구** — `Codex → Antigravity → Claude Code` (최대 5회)
4. **범용 3-AI 바이브 코딩 파이프라인** — `Codex → Antigravity → Claude Code` (최대 5회)

> `~/` 경로는 실행 시 OS 홈 디렉터리로 자동 확장됩니다. 실제 CLI 모드에서는 작업 폴더가 실제로 존재해야 하므로, 먼저 폴더를 만들고 `git init` 해두면 **우측 Git Diff 뷰어**에 변경 파일이 자동으로 표시됩니다.

---

## 사용 흐름

1. **진단 확인**: 좌측 **로컬 CLI 연결 상태**에서 `실제 CLI` / `Mock` 연결 여부를 확인합니다.
2. **세션 시작**: 프리셋을 고르거나 목표를 입력하고, `자동 토스` 또는 `단계별 승인`을 선택한 뒤 **협업 시작하기**를 누릅니다.
3. **실시간 관전 & 승인**:
   - `자동 토스`: AI끼리 끝날 때까지(또는 `maxLoops` 도달 시까지) 자동으로 토스합니다.
   - `단계별 승인`: 매 턴이 끝날 때마다 하단 승인 배너에서 다음 대상·지시문을 확인/수정한 뒤 **승인하고 토스**를 누릅니다.
4. **중간 개입**: 언제든 하단 입력창에서 `자동 라우팅` 또는 특정 AI를 지정해 추가 지시를 보낼 수 있습니다.
5. **변경 파일 / 로그 확인**: 우측 탭에서 `git diff`와 CLI 실행 명령어·종료 코드(`exit 0`)·소요 시간을 바로 확인합니다.

---

## 환경변수 설정 (선택)

실행 경로가 기본 `PATH`와 다르거나 추가 CLI 옵션을 넘기고 싶다면 [.env.example](.env.example)을 참고해 환경변수를 지정하세요.

| 변수 | 기본값 | 설명 |
| :--- | :--- | :--- |
| `PORT` / `HOST` | `4170` / `127.0.0.1` | 오케스트레이터 서버 바인딩 |
| `GREAT_AI_DB_PATH` | `.great-ai/great-ai.db` | SQLite 세션 DB 파일 경로 |
| `GREAT_AI_CODEX_BIN` | `codex` | Codex CLI 실행 파일 경로 |
| `GREAT_AI_CODEX_EXTRA_ARGS` | *(없음)* | Codex 추가 플래그 (예: `--sandbox workspace-write`) |
| `GREAT_AI_AGY_BIN` | `agy` | Antigravity CLI 실행 파일 경로 |
| `GREAT_AI_AGY_EXTRA_ARGS` | *(없음)* | Antigravity 추가 플래그 |
| `GREAT_AI_CLAUDE_BIN` | `claude` | Claude Code CLI 실행 파일 경로 |
| `GREAT_AI_CLAUDE_EXTRA_ARGS` | *(없음)* | Claude Code 추가 플래그 (예: `--no-session-persistence`) |

---

## 개발 & 테스트 명령어

```bash
pnpm build       # shared · server · web 전체 빌드
pnpm typecheck   # 3개 패키지 TypeScript 타입 체크
pnpm test        # Vitest 단위/통합/CLI E2E 테스트 전체 실행
pnpm run doctor  # 로컬 CLI 진단 리포트 출력
```

자세한 내부 구조와 API 명세는 [docs/architecture.md](docs/architecture.md)에서 확인할 수 있습니다.

---

## 문제 해결 (FAQ)

- **`pnpm doctor`가 GreatAI 진단 대신 pnpm 자체 진단을 출력할 때**  
  `pnpm 12`에는 내장 `doctor` 명령이 있으므로 **`pnpm run doctor`**로 실행하세요.
- **실제 CLI 모드에서 `작업 폴더를 찾을 수 없습니다` 오류가 날 때**  
  지정한 `cwd` 폴더를 먼저 PC에 생성하고 Git 프로젝트라면 `git init` 후 다시 시도하세요.
- **Windows에서 CLI를 찾지 못할 때**  
  터미널을 새로 열어 `codex --version`, `agy --version`, `claude --version`이 각각 동작하는지 확인하거나, `GREAT_AI_*_BIN` 환경변수에 전체 경로를 지정하세요.
## 바탕화면 바로가기 만들기 (Windows)

`scripts\create-desktop-shortcut.bat` 를 더블클릭하면 바탕화면에 `GreatAI` 바로가기가 생깁니다.
바로가기를 실행하면 `scripts\start.bat` 이 돌아가며 서버가 시작됩니다. 이후 브라우저에서 http://localhost:5173 을 여세요.
