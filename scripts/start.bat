@echo off
chcp 65001 >nul
setlocal

cd /d "%~dp0\.."

echo === GreatAI 로컬 CLI 3-AI 협업 스튜디오 시작 ===

where node >nul 2>nul
if errorlevel 1 (
  echo [오류] Node.js 22+가 설치되어 있지 않습니다. https://nodejs.org 에서 먼저 설치하세요.
  pause
  exit /b 1
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo [오류] pnpm이 설치되어 있지 않습니다. "npm install -g pnpm" 후 다시 실행하세요.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo 의존성을 설치합니다 ^(pnpm install^)...
  call pnpm install
  if errorlevel 1 exit /b 1
)

echo 로컬 CLI 연결 상태를 점검합니다...
call pnpm run doctor

echo.
echo 서버^(http://127.0.0.1:4170^)와 웹 스튜디오^(http://localhost:5173^)를 시작합니다.
echo 브라우저에서 http://localhost:5173 을 열어 사용하세요. ^(종료: Ctrl+C^)
echo.

call pnpm dev
