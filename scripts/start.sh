#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== GreatAI 로컬 CLI 3-AI 협업 스튜디오 시작 ==="

if ! command -v node >/dev/null 2>&1; then
  echo "❌ Node.js 22+가 설치되어 있지 않습니다. https://nodejs.org 에서 먼저 설치하세요."
  exit 1
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "❌ pnpm이 설치되어 있지 않습니다. 'corepack enable' 또는 'npm install -g pnpm' 후 다시 실행하세요."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "📦 의존성을 설치합니다 (pnpm install)..."
  pnpm install
fi

echo "🔍 로컬 CLI 연결 상태를 점검합니다..."
pnpm run doctor || true

echo ""
echo "🚀 서버(http://127.0.0.1:4170)와 웹 스튜디오(http://localhost:5173)를 시작합니다."
echo "   브라우저에서 http://localhost:5173 을 열어 사용하세요. (종료: Ctrl+C)"
echo ""

exec pnpm dev
