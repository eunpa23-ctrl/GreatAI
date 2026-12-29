import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { captureGitDiff } from '../src/engine/gitDiff.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'great-ai-gitdiff-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('captureGitDiff', () => {
  it('returns isGitRepo: false for non-git directories', async () => {
    const dir = createTempDir();
    const snapshot = await captureGitDiff(dir);
    expect(snapshot.isGitRepo).toBe(false);
    expect(snapshot.files).toEqual([]);
    expect(snapshot.diffText).toBe('');
  });

  it('captures modified and untracked files in a git repo', async () => {
    const dir = createTempDir();
    execFileSync('git', ['init'], { cwd: dir });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir });

    writeFileSync(path.join(dir, 'hello.txt'), 'line 1\n', 'utf8');
    execFileSync('git', ['add', 'hello.txt'], { cwd: dir });
    execFileSync('git', ['commit', '-m', 'Initial commit'], { cwd: dir });

    writeFileSync(path.join(dir, 'hello.txt'), 'line 1\nline 2\n', 'utf8');
    writeFileSync(path.join(dir, 'new_file.txt'), 'untracked\n', 'utf8');

    const snapshot = await captureGitDiff(dir);
    expect(snapshot.isGitRepo).toBe(true);
    expect(snapshot.files).toEqual(
      expect.arrayContaining([
        { path: 'hello.txt', status: 'modified' },
        { path: 'new_file.txt', status: 'untracked' },
      ]),
    );
    expect(snapshot.diffText).toContain('+line 2');
    expect(snapshot.summary).toContain('변경 파일 2개');
  });
});
