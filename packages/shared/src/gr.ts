/** A GR number is exactly 6 digits. Spaces typed by mistake are removed. */
export const GR_PATTERN = /^[0-9]{6}$/;

export function normalizeGr(input: string): string {
  return input.trim().replace(/\s+/g, '');
}

export function isValidGr(input: string): boolean {
  return GR_PATTERN.test(normalizeGr(input));
}

/**
 * Students and faculty sign in with their GR number. The login system needs an email-shaped name,
 * so each GR number maps to an internal address that never receives mail. Real emails are only used
 * for one-time codes and password resets.
 */
export const GR_LOGIN_DOMAIN = 'students.eventhive-su.in';

export function grLoginEmail(gr: string): string {
  return `${normalizeGr(gr).toLowerCase()}@${GR_LOGIN_DOMAIN}`;
}

/** a***@example.com : shows enough for the owner to recognise their address and nobody else. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  return `${local.slice(0, 1)}${'*'.repeat(Math.max(local.length - 1, 2))}@${domain}`;
}

export function ageFromDob(dob: string | Date, today: Date = new Date()): number {
  const d = typeof dob === 'string' ? new Date(`${dob}T00:00:00Z`) : dob;
  let age = today.getUTCFullYear() - d.getUTCFullYear();
  const m = today.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < d.getUTCDate())) age -= 1;
  return age;
}
