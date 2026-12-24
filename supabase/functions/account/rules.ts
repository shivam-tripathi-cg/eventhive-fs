// Rules used by BOTH the browser and the server. The server is the one that enforces them.
// Keep this file free of imports so it runs in Deno, Vite and Node.

export const GR_PATTERN = /^[0-9]{6}$/;
export const GR_LOGIN_DOMAIN = 'students.eventhive-su.in';
export const PASSWORD_MIN = 10;

export const normalizeGr = (input: string): string => input.trim().replace(/\s+/g, '');
export const isValidGr = (input: string): boolean => GR_PATTERN.test(normalizeGr(input));
/** Internal login name for a GR number. It never receives mail. */
export const grLoginEmail = (gr: string): string => `${normalizeGr(gr)}@${GR_LOGIN_DOMAIN}`;

export const normalizeEmail = (input: string): string => input.trim().toLowerCase();
// Letters, digits and the usual symbols before the @; a real domain with a letters-only ending (.com, .in, .co.in) after it.
const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}$/i;
export const isValidEmail = (input: string): boolean => {
  const local = input.split('@')[0] ?? '';
  return input.length <= 200 && local.length <= 64 && !local.startsWith('.') && !local.endsWith('.') && !input.includes('..') && EMAIL.test(input);
};
export const emailDomain = (email: string): string => email.slice(email.lastIndexOf('@') + 1).toLowerCase();
export const isValidPhone = (input: string): boolean => /^\+?[0-9][0-9 -]{7,18}$/.test(input.trim());
export const isValidName = (input: string): boolean => input.trim().length >= 2 && input.trim().length <= 120;
export const isValidUuid = (input: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input);
export const isValidCode = (input: string): boolean => /^[0-9]{6}$/.test(input);

export function isValidDob(input: string, today: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) return false;
  const d = new Date(`${input}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== input) return false;
  return input >= '1940-01-01' && d.getTime() <= today.getTime();
}

const COMMON = [
  'password', 'qwerty', '12345678', '123456789', 'iloveyou', 'welcome', 'letmein', 'admin',
  'abc123', 'abcd1234', 'eventhive', 'swaminarayan', 'india123', '1q2w3e4r',
];

/** Returns a plain sentence explaining the problem, or null when the password is acceptable. */
export function passwordProblem(password: string, about: { gr?: string; email?: string } = {}): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (new TextEncoder().encode(password).length > 72) return 'Use at most 72 characters.';
  const low = password.toLowerCase();
  if (about.gr && low.includes(about.gr)) return 'Do not use your GR number in the password.';
  const local = about.email?.toLowerCase().split('@')[0];
  if (local && local.length >= 4 && low.includes(local)) return 'Do not use your email name in the password.';
  const trimmed = low.replace(/[^a-z0-9]/g, '');
  const isCommon = COMMON.some((word) => trimmed.startsWith(word) && trimmed.slice(word.length).replace(/[0-9]/g, '') === '');
  if (isCommon || /^(.)\1+$/.test(password) || '01234567890123456789'.includes(password)) {
    return 'This password is too easy to guess. Try a few unrelated words.';
  }
  return null;
}

/** a***@example.com : enough for the owner to recognise, not enough for anyone else. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  return `${local.slice(0, 1)}${'*'.repeat(Math.max(local.length - 1, 2))}@${domain}`;
}
