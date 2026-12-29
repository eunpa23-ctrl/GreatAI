import { spawn } from 'node:child_process';
import type { GitDiffSnapshot, GitFileChange } from '@great-ai/shared';

interface GitExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

const GIT_TIMEOUT_MS = 5000;

function runGit(cwd: string, args: string[]): Promise<GitExecResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (res: GitExecResult) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    let child;
    try {
      child = spawn('git', args, {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      finish({
        exitCode: null,
        stdout: '',
        stderr: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore if exited.
      }
      finish({ exitCode: null, stdout, stderr: `${stderr}\ngit 명령 제한 시간 초과` });
    }, GIT_TIMEOUT_MS);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      finish({ exitCode: null, stdout, stderr: err.message });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      finish({ exitCode: code, stdout, stderr });
    });
  });
}

function parsePorcelainStatus(output: string): GitFileChange[] {
  const files: GitFileChange[] = [];
  const lines = output.split(/\r?\n/).filter((line) => line.length >= 3);

  for (const line of lines) {
    const code = line.slice(0, 2);
    let filePath = line.slice(3).trim();
    if (filePath.includes(' -> ')) {
      filePath = filePath.split(' -> ').pop()!.trim();
    }
    if (!filePath) continue;

    let status: GitFileChange['status'] = 'modified';
    if (code === '??') {
      status = 'untracked';
    } else if (code.includes('A')) {
      status = 'added';
    } else if (code.includes('D')) {
      status = 'deleted';
    } else if (code.includes('R')) {
      status = 'renamed';
    }

    files.push({ path: filePath, status });
  }

  return files;
}

function countDiffLines(diffText: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) additions += 1;
    else if (line.startsWith('-')) deletions += 1;
  }
  return { additions, deletions };
}

export async function captureGitDiff(
  cwd: string,
  maxDiffChars = 16000,
): Promise<GitDiffSnapshot> {
  const capturedAt = new Date().toISOString();

  const inside = await runGit(cwd, ['rev-parse', '--is-inside-work-tree']);
  if (inside.exitCode !== 0 || inside.stdout.trim() !== 'true') {
    return {
      capturedAt,
      cwd,
      isGitRepo: false,
      files: [],
      diffText: '',
      summary: 'Git 저장소가 아닙니다.',
    };
  }

  const statusRes = await runGit(cwd, ['status', '--porcelain=v1']);
  const files = statusRes.exitCode === 0 ? parsePorcelainStatus(statusRes.stdout) : [];

  let diffText = '';
  const diffHead = await runGit(cwd, ['diff', 'HEAD']);
  if (diffHead.exitCode === 0) {
    diffText = diffHead.stdout;
  } else {
    // HEAD may not exist yet in a freshly initialized repository.
    const [unstaged, staged] = await Promise.all([
      runGit(cwd, ['diff']),
      runGit(cwd, ['diff', '--cached']),
    ]);
    diffText = [staged.stdout, unstaged.stdout].filter(Boolean).join('\n');
  }

  const { additions, deletions } = countDiffLines(diffText);
  if (diffText.length > maxDiffChars) {
    diffText = `${diffText.slice(0, maxDiffChars)}\n... (전체 ${diffText.length}자 중 ${maxDiffChars}자만 표시)`;
  }

  const summary =
    files.length === 0
      ? '변경 사항 없음'
      : `변경 파일 ${files.length}개 (+${additions} -${deletions})`;

  return {
    capturedAt,
    cwd,
    isGitRepo: true,
    files,
    diffText,
    summary,
  };
}
