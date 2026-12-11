import { describe, expect, it } from 'vitest';
import { applyThresholds } from '../supabase/functions/_shared/moderation.ts';

describe('moderation thresholds', () => {
  it('hides prohibited content at confidence 0.8 and above', () => {
    expect(applyThresholds({ category: 'hate', confidence: 0.8, involves_minors: false })).toBe('hidden');
    expect(applyThresholds({ category: 'spam', confidence: 0.9, involves_minors: false })).toBe('hidden');
  });

  it('flags prohibited content between 0.5 and 0.8', () => {
    expect(applyThresholds({ category: 'harassment', confidence: 0.79, involves_minors: false })).toBe('flagged');
    expect(applyThresholds({ category: 'spam', confidence: 0.5, involves_minors: false })).toBe('flagged');
  });

  it('approves prohibited content below 0.5', () => {
    expect(applyThresholds({ category: 'violence', confidence: 0.49, involves_minors: false })).toBe('approved');
  });

  it.each(['mockery', 'profanity'] as const)('flags %s for human review at any confidence', (category) => {
    expect(applyThresholds({ category, confidence: 0.1, involves_minors: false })).toBe('flagged');
  });

  it('always hides sexual content involving minors', () => {
    expect(applyThresholds({ category: 'sexual', confidence: 0.01, involves_minors: true })).toBe('hidden');
  });

  it('approves neutral content', () => {
    expect(applyThresholds({ category: 'none', confidence: 1, involves_minors: false })).toBe('approved');
  });
});
