import { describe, expect, it } from 'vitest';
import { fieldRow, settingsForm, settingsRow, tierRow, type FieldForm, type SettingsForm } from './registration';

const pass: SettingsForm = { ...settingsForm(null), mode: 'pass' };
const error = (r: { ok: boolean; error?: string }) => (r.ok ? '' : r.error);

describe('registration settings', () => {
  it('starts with the same defaults as the database', () => {
    expect(settingsForm(null)).toMatchObject({ mode: 'info', allow_students: true, allow_faculty: true, allow_guests: false, allow_self_entered: true, waitlist_enabled: true, team_enabled: false });
  });

  it('sends only the mode when there is no registration of our own', () => {
    expect(settingsRow({ ...pass, mode: 'info', capacity: 'junk' })).toEqual({ ok: true, row: { mode: 'info', external_url: null } });
  });

  it('needs an https link for another website', () => {
    expect(error(settingsRow({ ...pass, mode: 'external', external_url: 'http://a.in' }))).toMatch(/https/);
    expect(settingsRow({ ...pass, mode: 'external', external_url: ' https://a.in/x ' })).toEqual({ ok: true, row: { mode: 'external', external_url: 'https://a.in/x' } });
  });

  it('treats empty seats as no limit and refuses wrong numbers', () => {
    const empty = settingsRow(pass);
    expect(empty.ok && empty.row.capacity).toBe(null);
    for (const capacity of ['0', '-3', '2.5', 'ten']) expect(error(settingsRow({ ...pass, capacity }))).toMatch(/Seats/);
  });

  it('needs at least one group', () => {
    expect(error(settingsRow({ ...pass, allow_students: false, allow_faculty: false }))).toMatch(/at least one/);
  });

  it('ignores team boxes unless it is a team event', () => {
    const r = settingsRow({ ...pass, team_min: '9', team_max: '1', capacity_unit: 'team' });
    expect(r.ok && r.row).toMatchObject({ team_enabled: false, team_min: 1, team_max: 1, capacity_unit: 'person' });
  });

  it('checks team sizes and that the smallest team fits', () => {
    const team = { ...pass, team_enabled: true };
    expect(error(settingsRow({ ...team, team_min: '5', team_max: '3' }))).toMatch(/Team size/);
    expect(error(settingsRow({ ...team, team_min: '', team_max: '3' }))).toMatch(/Team size/);
    expect(error(settingsRow({ ...team, team_min: '3', capacity: '2' }))).toMatch(/bigger/);
    const teams = settingsRow({ ...team, team_min: '3', capacity: '2', capacity_unit: 'team' });
    expect(teams.ok && teams.row).toMatchObject({ capacity: 2, capacity_unit: 'team', team_min: 3, team_max: 4 });
  });

  it('keeps times in IST both ways', () => {
    const r = settingsRow({ ...pass, cancel_until: '2027-02-01T18:30' });
    expect(r.ok && r.row.cancel_until).toBe('2027-02-01T18:30:00+05:30');
    const saved = { ...(r.ok ? r.row : null), cancel_until: '2027-02-01T13:00:00+00:00', hold_hours: null, capacity: null } as never;
    expect(settingsForm(saved).cancel_until).toBe('2027-02-01T18:30');
  });
});

describe('pass levels', () => {
  const tier = { name: ' Normal ', benefits: 'Entry\n\n Snacks ', price_inr: '0', is_active: true, sort: '10' };
  it('cleans the values', () => {
    expect(tierRow(tier)).toEqual({ ok: true, row: { name: 'Normal', benefits: ['Entry', 'Snacks'], price_inr: 0, is_active: true, sort: 10 } });
  });
  it('refuses a missing or wrong price', () => {
    for (const price_inr of ['', '-1', '99.5']) expect(tierRow({ ...tier, price_inr }).ok).toBe(false);
  });
});

describe('form questions', () => {
  const q: FieldForm = { label: 'T-shirt size', field_type: 'dropdown', help_text: '', options: 'S\nM\nL', is_required: true, is_active: true, sort: '' };
  it('keeps choices for choice questions only', () => {
    const drop = fieldRow(q);
    expect(drop.ok && drop.row).toMatchObject({ options: ['S', 'M', 'L'], help_text: null, sort: 100 });
    const text = fieldRow({ ...q, field_type: 'text' });
    expect(text.ok && text.row.options).toEqual([]);
  });
  it('allows a single tick box with no choices', () => {
    expect(fieldRow({ ...q, field_type: 'checkbox', options: '' }).ok).toBe(true);
  });
  it('needs two different choices for a pick-one question', () => {
    expect(error(fieldRow({ ...q, options: 'S' }))).toMatch(/2 choices/);
    expect(error(fieldRow({ ...q, options: 'S\nS' }))).toMatch(/twice/);
  });
});
