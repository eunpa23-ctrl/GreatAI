import { runDoctor } from './adapters/registry.js';

const INVOKE_PATTERNS: Record<string, { cmd: string; envBin: string; envExtra: string }> = {
  codex: {
    cmd: 'codex exec --skip-git-repo-check -s <read-only|workspace-write> <prompt>',
    envBin: 'GREAT_AI_CODEX_BIN',
    envExtra: 'GREAT_AI_CODEX_EXTRA_ARGS',
  },
  agy: {
    cmd: 'agy -p <prompt>',
    envBin: 'GREAT_AI_AGY_BIN',
    envExtra: 'GREAT_AI_AGY_EXTRA_ARGS',
  },
  claude: {
    cmd: 'claude -p --output-format text <prompt>',
    envBin: 'GREAT_AI_CLAUDE_BIN',
    envExtra: 'GREAT_AI_CLAUDE_EXTRA_ARGS',
  },
};

async function main() {
  const report = await runDoctor('cli');

  console.log('=== GreatAI 로컬 CLI 연결 진단 (doctor) ===');
  console.log(`확인 시각: ${report.checkedAt}`);
  console.log(`모드: ${report.mode} (API 키 미사용, 로컬 구독 CLI 전용)`);
  console.log('');

  for (const agent of report.agents) {
    const mark = agent.installed ? '✅ 설치됨' : '❌ 미설치';
    const meta = INVOKE_PATTERNS[agent.id];
    console.log(`[${mark}] ${agent.name} (${agent.command})`);
    if (agent.resolvedPath) {
      console.log(`  - 경로: ${agent.resolvedPath}`);
    }
    if (agent.version) {
      console.log(`  - 버전: ${agent.version}`);
    }
    if (meta) {
      console.log(`  - 호출 방식: ${meta.cmd}`);
      console.log(`  - 환경변수 오버라이드: ${meta.envBin}, ${meta.envExtra}`);
    }
    console.log(`  - 안내: ${agent.message}`);
  }

  console.log('');
  if (report.allReady) {
    console.log('모든 로컬 CLI가 준비되었습니다. `pnpm dev`로 스튜디오를 실행하세요.');
  } else {
    console.log('일부 CLI가 아직 설치되지 않았습니다. 개발/체험 시에는 UI에서 Mock 모드를 선택할 수 있습니다.');
  }
}

main().catch((err) => {
  console.error('진단 실행 중 오류가 발생했습니다:', err);
  process.exit(1);
});
