import type { WorkflowPreset } from './types.js';

export const WORKFLOW_PRESETS: WorkflowPreset[] = [
  {
    id: 'youtube-shorts',
    title: '유튜브 쇼츠 자동 컷편집 & 자막기',
    description: '무음 구간 자동 제거, 9:16 세로 크롭, 한글 자막 burn-in 및 테스트 파이프라인',
    goal: '긴 촬영 원본 영상에서 무음 구간을 자동으로 제거하고 9:16 유튜브 쇼츠용 한글 자막을 입혀주는 파이썬 도구를 설계·구현·검수해줘.',
    defaultCwd: '~/projects/youtube-auto-shorts',
    roles: {
      planner: 'codex',
      coder: 'agy',
      reviewer: 'claude',
    },
    maxLoops: 6,
    category: 'youtube',
  },
  {
    id: 'youtube-highlight',
    title: '유튜브 롱폼 → 하이라이트 클립 추출기',
    description: '오디오 에너지 피크와 채팅 반응 밀도를 분석해 Top 5 클립을 자동 추출',
    goal: '1시간 분량 유튜브 롱폼 영상에서 오디오 에너지 피크와 채팅 반응이 몰리는 Top 5 하이라이트 구간을 자동으로 추출하는 도구를 만들어줘.',
    defaultCwd: '~/projects/yt-highlight-extractor',
    roles: {
      planner: 'claude',
      coder: 'agy',
      reviewer: 'codex',
    },
    maxLoops: 5,
    category: 'youtube',
  },
  {
    id: 'youtube-content-kit',
    title: '유튜브 대본 · 후킹 제목 · 썸네일 기획 도구',
    description: '영상 주제를 넣으면 대본 초안, 클릭률 높은 제목 후보, 썸네일 문구 JSON/마크다운 생성',
    goal: '유튜브 영상 주제와 타겟 시청자를 입력하면 오프닝 후킹 멘트, 챕터별 대본 구조, 제목 후보 10개, 썸네일 문구를 정리해 파일로 출력하는 CLI 도구를 만들어줘.',
    defaultCwd: '~/projects/yt-content-kit',
    roles: {
      planner: 'codex',
      coder: 'agy',
      reviewer: 'claude',
    },
    maxLoops: 5,
    category: 'youtube',
  },
  {
    id: 'general-vibe-coding',
    title: '범용 3-AI 바이브 코딩 파이프라인',
    description: '새 기능 설계 → 로컬 코드 작성·테스트 → 코드 리뷰·최종 승인 표준 루프',
    goal: '현재 프로젝트 폴더의 구조를 먼저 파악한 뒤, 요구사항에 맞는 기능을 구현하고 테스트까지 통과시켜줘.',
    defaultCwd: '~/projects/my-app',
    roles: {
      planner: 'codex',
      coder: 'agy',
      reviewer: 'claude',
    },
    maxLoops: 5,
    category: 'general',
  },
];
