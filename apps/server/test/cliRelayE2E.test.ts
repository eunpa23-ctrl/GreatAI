import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AgyAdapter } from '../src/adapters/agy.js';
import { ClaudeAdapter } from '../src/adapters/claude.js';
import { CodexAdapter } from '../src/adapters/codex.js';
import { RelayEngine } from '../src/engine/relayEngine.js';
import { SessionStore } from '../src/store/sessionStore.js';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function writeFakeCli(binDir: string, name: string, scriptBody: string): string {
  const filePath = path.join(binDir, name);
  const content = `#!/usr/bin/env node\n${scriptBody}\n`;
  writeFileSync(filePath, content, 'utf8');
  chmodSync(filePath, 0o755);
  return filePath;
}

describe('Real CLI subprocess relay E2E', () => {
  it('runs codex -> agy (writes real file) -> claude -> done with git diff capture and SQLite persistence', async () => {
    const repoDir = createTempDir('great-ai-cli-repo-');
    const binDir = createTempDir('great-ai-cli-bins-');

    execFileSync('git', ['init'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
    writeFileSync(path.join(repoDir, 'README.md'), '# Shorts Tool\n', 'utf8');
    execFileSync('git', ['add', 'README.md'], { cwd: repoDir });
    execFileSync('git', ['commit', '-m', 'Initial'], { cwd: repoDir });

    const codexBin = writeFakeCli(
      binDir,
      'fake-codex',
      `
      const args = process.argv.slice(2);
      if (!args.includes('exec') || !args.includes('read-only')) {
        console.error('Missing expected codex flags: ' + JSON.stringify(args));
        process.exit(2);
      }
      console.log('기획 지시서 작성 완료');
      console.log('\`\`\`json');
      console.log(JSON.stringify({
        next: 'agy',
        status: 'continue',
        summary: 'shorts.py 생성 지시',
        instruction: 'shorts.py 파일을 생성하세요.'
      }));
      console.log('\`\`\`');
      `,
    );

    const agyBin = writeFakeCli(
      binDir,
      'fake-agy',
      `
      const fs = require('node:fs');
      const path = require('node:path');
      const args = process.argv.slice(2);
      if (args[0] !== '-p') {
        console.error('Expected agy -p flag, got: ' + JSON.stringify(args));
        process.exit(2);
      }
      fs.writeFileSync(path.join(process.cwd(), 'shorts.py'), 'print("shorts ready")\\n', 'utf8');
      console.log('shorts.py 파일 생성 완료');
      console.log('\`\`\`json');
      console.log(JSON.stringify({
        next: 'claude',
        status: 'continue',
        summary: 'shorts.py 구현 완료',
        instruction: '생성된 shorts.py를 검수하세요.'
      }));
      console.log('\`\`\`');
      `,
    );

    const claudeBin = writeFakeCli(
      binDir,
      'fake-claude',
      `
      const args = process.argv.slice(2);
      if (args[0] !== '-p' || !args.includes('--output-format')) {
        console.error('Missing expected claude flags: ' + JSON.stringify(args));
        process.exit(2);
      }
      const prompt = args[args.length - 1] || '';
      if (!prompt.includes('shorts.py')) {
        console.error('Expected git diff / summary referencing shorts.py in reviewer prompt');
        process.exit(3);
      }
      console.log('✅ 최종 승인합니다.');
      console.log('\`\`\`json');
      console.log(JSON.stringify({
        next: 'done',
        status: 'done',
        summary: '최종 승인',
        instruction: '완료 보고'
      }));
      console.log('\`\`\`');
      `,
    );

    const store = new SessionStore(':memory:');
    const engine = new RelayEngine({
      store,
      adapterFactory: () => ({
        codex: new CodexAdapter(codexBin, []),
        agy: new AgyAdapter(agyBin, []),
        claude: new ClaudeAdapter(claudeBin, []),
      }),
    });

    try {
      const created = engine.createSession({
        goal: '유튜브 쇼츠 스크립트 만들어줘',
        cwd: repoDir,
        adapterMode: 'cli',
        executionMode: 'auto',
        autoStart: true,
      });

      const finished = await engine.waitForIdle(created.session.id, 10000);
      expect(finished.session.status).toBe('completed');
      expect(finished.session.loopCount).toBe(3);
      expect(finished.messages.map((m) => m.sender)).toEqual(['user', 'codex', 'agy', 'claude']);
      expect(readFileSync(path.join(repoDir, 'shorts.py'), 'utf8')).toContain('shorts ready');
      expect(finished.latestDiff?.isGitRepo).toBe(true);
      expect(finished.latestDiff?.files).toEqual(
        expect.arrayContaining([{ path: 'shorts.py', status: 'untracked' }]),
      );

      const reloaded = store.getSessionDetail(created.session.id)!;
      expect(reloaded.session.status).toBe('completed');
      expect(reloaded.messages).toHaveLength(4);
    } finally {
      engine.shutdown();
      store.close();
    }
  });
});
