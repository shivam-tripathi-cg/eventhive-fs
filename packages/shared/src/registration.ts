// Registration settings, pass levels and form questions: what the admin types, turned into database rows.
// The database enforces the same limits again; these checks only give a clear message early.
import { fromIstInput, toIstInput } from './format';

export const REG_MODES = {
  info: 'Information only (no registration)',
  pass: 'Pass booking (“Book pass” button)',
  form: 'Registration form (“Register” button)',
  external: 'Link to another website',
} as const;
export type RegMode = keyof typeof REG_MODES;

export const FIELD_TYPES = {
  text: 'Short text',
  textarea: 'Long text',
  number: 'Number',
  dropdown: 'Dropdown (pick one)',
  radio: 'Buttons (pick one)',
  checkbox: 'Tick boxes',
} as const;
export type FieldType = keyof typeof FIELD_TYPES;

export type Checked<T> = { ok: true; row: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false, error }) as const;
const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);

/** Whole number from an input box: null when empty, NaN when it is not a whole number in range. */
function whole(text: string, min: number, max: number): number | null {
  const t = text.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
}

export interface SettingsForm {
  mode: RegMode;
  external_url: string;
  allow_students: boolean;
  allow_faculty: boolean;
  allow_guests: boolean;
  allow_self_entered: boolean;
  capacity: string;
  capacity_unit: 'person' | 'team';
  waitlist_enabled: boolean;
  team_enabled: boolean;
  team_min: string;
  team_max: string;
  /** Value of a datetime box, in IST. */
  cancel_until: string;
  hold_hours: string;
}

export interface SettingsRow {
  mode: RegMode;
  external_url: string | null;
  allow_students?: boolean;
  allow_faculty?: boolean;
  allow_guests?: boolean;
  allow_self_entered?: boolean;
  capacity?: number | null;
  capacity_unit?: 'person' | 'team';
  waitlist_enabled?: boolean;
  team_enabled?: boolean;
  team_min?: number;
  team_max?: number;
  cancel_until?: string | null;
  hold_hours?: number | null;
}

type Saved = { [K in keyof Required<SettingsRow>]: unknown };

/** The form for an event: its saved row, or the same defaults the database uses. */
export function settingsForm(saved: Saved | null): SettingsForm {
  if (!saved) {
    return {
      mode: 'info', external_url: '', allow_students: true, allow_faculty: true, allow_guests: false,
      allow_self_entered: true, capacity: '', capacity_unit: 'person', waitlist_enabled: true,
      team_enabled: false, team_min: '2', team_max: '4', cancel_until: '', hold_hours: '',
    };
  }
  const r = saved as Required<SettingsRow>;
  return {
    mode: r.mode,
    external_url: r.external_url ?? '',
    allow_students: r.allow_students,
    allow_faculty: r.allow_faculty,
    allow_guests: r.allow_guests,
    allow_self_entered: r.allow_self_entered,
    capacity: r.capacity?.toString() ?? '',
    capacity_unit: r.capacity_unit,
    waitlist_enabled: r.waitlist_enabled,
    team_enabled: r.team_enabled,
    team_min: r.team_enabled ? String(r.team_min) : '2',
    team_max: r.team_enabled ? String(r.team_max) : '4',
    cancel_until: r.cancel_until ? toIstInput(r.cancel_until) : '',
    hold_hours: r.hold_hours?.toString() ?? '',
  };
}

export function settingsRow(f: SettingsForm): Checked<SettingsRow> {
  // Without our own registration only the mode is sent, so earlier settings stay for later.
  if (f.mode === 'info') return { ok: true, row: { mode: f.mode, external_url: null } };
  if (f.mode === 'external') {
    const url = f.external_url.trim();
    if (!/^https:\/\/\S+$/.test(url)) return fail('Paste the full link, starting with https://');
    return { ok: true, row: { mode: f.mode, external_url: url } };
  }
  if (!f.allow_students && !f.allow_faculty && !f.allow_guests) return fail('Choose at least one group that can register.');
  const capacity = whole(f.capacity, 1, 100000);
  if (Number.isNaN(capacity)) return fail('Seats must be a whole number (1 or more), or empty for no limit.');
  let min = 1;
  let max = 1;
  if (f.team_enabled) {
    min = whole(f.team_min, 1, 20) ?? NaN;
    max = whole(f.team_max, 2, 20) ?? NaN;
    if (Number.isNaN(min) || Number.isNaN(max) || min > max) {
      return fail('Team size: smallest 1 to 20, largest 2 to 20, and smallest cannot be more than largest.');
    }
  }
  const unit = f.team_enabled ? f.capacity_unit : 'person';
  if (capacity !== null && unit === 'person' && min > capacity) return fail('The smallest team is bigger than the number of seats.');
  const hold = whole(f.hold_hours, 1, 168);
  if (Number.isNaN(hold)) return fail('Payment time must be 1 to 168 hours, or empty.');
  return {
    ok: true,
    row: {
      mode: f.mode,
      external_url: null,
      allow_students: f.allow_students,
      allow_faculty: f.allow_faculty,
      allow_guests: f.allow_guests,
      allow_self_entered: f.allow_self_entered,
      capacity,
      capacity_unit: unit,
      waitlist_enabled: f.waitlist_enabled,
      team_enabled: f.team_enabled,
      team_min: min,
      team_max: max,
      cancel_until: f.cancel_until ? fromIstInput(f.cancel_until) : null,
      hold_hours: hold,
    },
  };
}

export interface TierForm { name: string; benefits: string; price_inr: string; is_active: boolean; sort: string }
export interface TierRow { name: string; benefits: string[]; price_inr: number; is_active: boolean; sort: number }

export function tierRow(f: TierForm): Checked<TierRow> {
  const name = f.name.trim();
  if (name.length < 2 || name.length > 40) return fail('The level name needs 2 to 40 letters.');
  const price = whole(f.price_inr, 0, 100000);
  if (price === null || Number.isNaN(price)) return fail('Enter the price in whole rupees (0 means free).');
  const benefits = lines(f.benefits);
  if (benefits.length > 10 || benefits.join('').length > 1000) return fail('Up to 10 benefits and 1000 letters in all.');
  const sort = whole(f.sort, 0, 100000);
  if (Number.isNaN(sort)) return fail('Order must be a whole number.');
  return { ok: true, row: { name, benefits, price_inr: price, is_active: f.is_active, sort: sort ?? 100 } };
}

export interface FieldForm {
  label: string; field_type: FieldType; help_text: string; options: string;
  is_required: boolean; is_active: boolean; sort: string;
}
export interface FieldRow {
  label: string; field_type: FieldType; help_text: string | null; options: string[];
  is_required: boolean; is_active: boolean; sort: number;
}

export const hasChoices = (type: FieldType) => type === 'dropdown' || type === 'radio' || type === 'checkbox';

export function fieldRow(f: FieldForm): Checked<FieldRow> {
  const label = f.label.trim();
  if (!label || label.length > 120) return fail('Write the question (up to 120 letters).');
  const help = f.help_text.trim();
  if (help.length > 200) return fail('The help text can be up to 200 letters.');
  const options = hasChoices(f.field_type) ? lines(f.options) : [];
  if ((f.field_type === 'dropdown' || f.field_type === 'radio') && options.length < 2) {
    return fail('Give at least 2 choices, one per line.');
  }
  if (new Set(options).size !== options.length) return fail('The same choice is written twice.');
  if (options.length > 30 || options.join('').length > 2000) return fail('Up to 30 choices and 2000 letters in all.');
  const sort = whole(f.sort, 0, 100000);
  if (Number.isNaN(sort)) return fail('Order must be a whole number.');
  return {
    ok: true,
    row: {
      label, field_type: f.field_type, help_text: help || null, options,
      is_required: f.is_required, is_active: f.is_active, sort: sort ?? 100,
    },
  };
}
