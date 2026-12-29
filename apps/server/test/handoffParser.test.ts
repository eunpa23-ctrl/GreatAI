import { describe, expect, it } from 'vitest';
import type { PipelineRoles } from '@great-ai/shared';
import { parseHandoff } from '../src/engine/handoffParser.js';

const ROLES: PipelineRoles = {
  planner: 'codex',
  coder: 'agy',
  reviewer: 'claude',
};

describe('parseHandoff', () => {
  it('parses valid fenced JSON handoff block', () => {
    const output = [
      '작업을 정리했습니다.',
      '```json',
      JSON.stringify({
        next: 'agy',
        status: 'continue',
        summary: '설계 완료',
        instruction: 'shorts_maker.py를 작성하세요.',
      }),
      '```',
    ].join('\n');

    const result = parseHandoff(output, 'codex', ROLES);
    expect(result.source).toBe('json_block');
    expect(result.payload).toEqual({
      next: 'agy',
      status: 'continue',
      summary: '설계 완료',
      instruction: 'shorts_maker.py를 작성하세요.',
    });
  });

  it('normalizes target aliases (antigravity, claude-code, gpt)', () => {
    const a1 = parseHandoff('```json\n{"next":"antigravity","status":"continue"}\n```', 'codex', ROLES);
    expect(a1.payload.next).toBe('agy');

    const a2 = parseHandoff('```json\n{"next":"claude-code","status":"continue"}\n```', 'agy', ROLES);
    expect(a2.payload.next).toBe('claude');

    const a3 = parseHandoff('```json\n{"next":"gpt","status":"continue"}\n```', 'claude', ROLES);
    expect(a3.payload.next).toBe('codex');
  });

  it('prefers the last fenced JSON block when multiple exist', () => {
    const output = [
      '예시:',
      '```json',
      '{"next":"codex","status":"continue","summary":"old"}',
      '```',
      '최종:',
      '```json',
      '{"next":"done","status":"done","summary":"final"}',
      '```',
    ].join('\n');

    const result = parseHandoff(output, 'claude', ROLES);
    expect(result.source).toBe('json_block');
    expect(result.payload.next).toBe('done');
    expect(result.payload.status).toBe('done');
    expect(result.payload.summary).toBe('final');
  });

  it('falls back from planner to coder when JSON block is missing', () => {
    const result = parseHandoff('설계를 작성했습니다. 구현해주세요.', 'codex', ROLES);
    expect(result.source).toBe('fallback');
    expect(result.payload.next).toBe('agy');
    expect(result.payload.status).toBe('continue');
    expect(result.warning).toBeTruthy();
  });

  it('falls back from coder to reviewer when JSON block is missing', () => {
    const result = parseHandoff('구현을 완료했습니다.', 'agy', ROLES);
    expect(result.source).toBe('fallback');
    expect(result.payload.next).toBe('claude');
    expect(result.payload.status).toBe('continue');
  });

  it('falls back reviewer approval text to done', () => {
    const result = parseHandoff('모든 테스트를 통과했습니다. 최종 승인합니다.', 'claude', ROLES);
    expect(result.source).toBe('fallback');
    expect(result.payload.next).toBe('done');
    expect(result.payload.status).toBe('done');
  });

  it('falls back reviewer revision text to coder', () => {
    const result = parseHandoff('버그가 있어 수정이 필요합니다.', 'claude', ROLES);
    expect(result.source).toBe('fallback');
    expect(result.payload.next).toBe('agy');
    expect(result.payload.status).toBe('continue');
  });

  it('falls back ambiguous reviewer text to user', () => {
    const result = parseHandoff('음... 추가 방향 논의가 필요해 보입니다.', 'claude', ROLES);
    expect(result.source).toBe('fallback');
    expect(result.payload.next).toBe('user');
    expect(result.payload.status).toBe('needs_user');
  });
});
