import { describe, expect, it } from 'vitest';
import { parseSettingInput, settingToText } from './settings';
import { parseAdminAccess } from './access';
import { formatIST } from './format';

describe('settings helpers', () => {
  it('keeps numbers as numbers and rejects junk', () => {
    expect(parseSettingInput(24, '48')).toEqual({ ok: true, value: 48 });
    expect(parseSettingInput(24, 'abc').ok).toBe(false);
    expect(parseSettingInput(24, '').ok).toBe(false);
  });
  it('treats empty text as null for text settings', () => {
    expect(parseSettingInput(null, '   ')).toEqual({ ok: true, value: null });
    expect(parseSettingInput('x', ' Hello ')).toEqual({ ok: true, value: 'Hello' });
  });
  it('round-trips values to text', () => {
    expect(settingToText(null)).toBe('');
    expect(settingToText('EventHive')).toBe('EventHive');
    expect(settingToText(24)).toBe('24');
  });
});

describe('access parsing', () => {
  it('handles a non-staff answer', () => {
    expect(parseAdminAccess({ is_staff: false }).isStaff).toBe(false);
  });
  it('reads role and permissions', () => {
    const a = parseAdminAccess({ is_staff: true, role: 'admin', is_active: true, aal2: true, permissions: ['events.manage'] });
    expect(a).toMatchObject({ isStaff: true, role: 'admin', aal2: true, permissions: ['events.manage'] });
  });
  it('is safe with garbage', () => {
    expect(parseAdminAccess(null).role).toBeNull();
    expect(parseAdminAccess([1, 2]).permissions).toEqual([]);
  });
});

describe('formatIST', () => {
  it('shows Indian time', () => {
    expect(formatIST('2026-10-04T13:00:00Z')).toContain('6:30');
  });
});
