import { runDoctor } from './adapters/registry.js';

async function main() {
  const report = await runDoctor('cli');

  console.log('=== GreatAI 로컬 CLI 연결 진단 (doctor) ===');
  console.log(`확인 시각: ${report.checkedAt}`);
  console.log(`모드: ${report.mode} (API 키 미사용, 로컬 구독 CLI 전용)`);
  console.log('');

  for (const agent of report.agents) {
    const mark = agent.installed ? '✅ 설치됨' : '❌ 미설치';
    console.log(`[${mark}] ${agent.name} (${agent.command})`);
    if (agent.resolvedPath) {
      console.log(`  - 경로: ${agent.resolvedPath}`);
    }
    if (agent.version) {
      console.log(`  - 버전: ${agent.version}`);
    }
    console.log(`  - 안내: ${agent.message}`);
  }

  console.log('');
  if (report.allReady) {
    console.log('모든 로컬 CLI가 준비되었습니다.');
  } else {
    console.log('일부 CLI가 아직 설치되지 않았습니다. 개발/테스트 시에는 --mock 모드(mode=mock)를 사용할 수 있습니다.');
  }
}

main().catch((err) => {
  console.error('진단 실행 중 오류가 발생했습니다:', err);
  process.exit(1);
});
