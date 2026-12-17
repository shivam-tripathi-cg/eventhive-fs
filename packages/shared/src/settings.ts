import type { Json } from './database.types';

/** Text shown in an input for a stored setting value. */
export function settingToText(value: Json): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

export type ParsedSetting = { ok: true; value: Json } | { ok: false; error: string };

/** Converts what the admin typed back to a JSON value, keeping the type of the original value. */
export function parseSettingInput(original: Json, text: string): ParsedSetting {
  if (typeof original === 'number') {
    const n = Number(text);
    return text.trim() !== '' && Number.isFinite(n) ? { ok: true, value: n } : { ok: false, error: 'Enter a number.' };
  }
  if (typeof original === 'boolean') {
    const t = text.trim().toLowerCase();
    return t === 'true' || t === 'false' ? { ok: true, value: t === 'true' } : { ok: false, error: 'Enter true or false.' };
  }
  if (original !== null && typeof original === 'object') {
    try {
      return { ok: true, value: JSON.parse(text) as Json };
    } catch {
      return { ok: false, error: 'Enter valid JSON.' };
    }
  }
  const trimmed = text.trim();
  return { ok: true, value: trimmed === '' ? null : trimmed };
}
