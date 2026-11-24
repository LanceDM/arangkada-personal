import { describe, expect, it } from 'vitest';
import type { LevelResult } from '@/domain/learner/attempt';
import { isMockExamUnlocked } from './mockExamUnlock';

const result = (levelId: number, completed: boolean) => ({ levelId, completed } as LevelResult);

describe('Eksamen Mode unlock', () => {
  it('opens only once the Final Mission (Level 12) is passed', () => {
    expect(isMockExamUnlocked({})).toBe(false);
    expect(isMockExamUnlocked({ 3: result(3, true), 11: result(11, true) })).toBe(false);
    expect(isMockExamUnlocked({ 12: result(12, false) })).toBe(false);
    expect(isMockExamUnlocked({ 12: result(12, true) })).toBe(true);
  });

  it('lets an admin in without it', () => {
    expect(isMockExamUnlocked({}, true)).toBe(true);
  });
});
