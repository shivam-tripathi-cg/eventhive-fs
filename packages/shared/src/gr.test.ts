import { describe, expect, it } from 'vitest';
import { ageFromDob, grLoginEmail, isValidGr, maskEmail, normalizeGr } from './gr';

describe('GR helpers', () => {
  it('removes spaces', () => {
    expect(normalizeGr('  123 456 ')).toBe('123456');
  });
  it('accepts exactly six digits and nothing else', () => {
    expect(isValidGr('123456')).toBe(true);
    expect(isValidGr(' 123 456 ')).toBe(true);
    expect(isValidGr('12345')).toBe(false);
    expect(isValidGr('1234567')).toBe(false);
    expect(isValidGr('AB1234')).toBe(false);
    expect(isValidGr('12-456')).toBe(false);
    expect(isValidGr('')).toBe(false);
  });
  it('builds the internal login address', () => {
    expect(grLoginEmail(' 123 456 ')).toBe('123456@students.eventhive-su.in');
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
