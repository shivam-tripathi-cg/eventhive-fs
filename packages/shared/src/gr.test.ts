import { describe, expect, it } from 'vitest';
import { ageFromDob, grLoginEmail, isValidGr, maskEmail, normalizeGr } from './gr';

describe('GR helpers', () => {
  it('normalises spacing and case', () => {
    expect(normalizeGr('  su 001 ')).toBe('SU001');
  });
  it('accepts normal GR numbers and rejects bad ones', () => {
    expect(isValidGr('2025SU0123')).toBe(true);
    expect(isValidGr('gr-12.3')).toBe(true);
    expect(isValidGr('A')).toBe(false);
    expect(isValidGr('A/B')).toBe(false);
    expect(isValidGr('')).toBe(false);
  });
  it('builds the internal login address', () => {
    expect(grLoginEmail(' SU 001 ')).toBe('su001@students.eventhive-su.in');
  });
  it('masks emails', () => {
    expect(maskEmail('asha@example.com')).toBe('a***@example.com');
    expect(maskEmail('a@example.com')).toBe('a**@example.com');
    expect(maskEmail('nonsense')).toBe('***');
  });
  it('calculates age from date of birth', () => {
    expect(ageFromDob('2005-03-04', new Date('2026-03-03T00:00:00Z'))).toBe(20);
    expect(ageFromDob('2005-03-04', new Date('2026-03-04T00:00:00Z'))).toBe(21);
  });
});
