// The rules live in one file that the server also uses, so the website and the server can never disagree.
export {
  GR_PATTERN, GR_LOGIN_DOMAIN, PASSWORD_MIN, normalizeGr, isValidGr, grLoginEmail, maskEmail,
  normalizeEmail, isValidEmail, isValidPhone, isValidName, isValidCode, isValidDob, passwordProblem,
} from '../../../supabase/functions/account/rules.ts';

export function ageFromDob(dob: string | Date, today: Date = new Date()): number {
  const d = typeof dob === 'string' ? new Date(`${dob}T00:00:00Z`) : dob;
  let age = today.getUTCFullYear() - d.getUTCFullYear();
  const m = today.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < d.getUTCDate())) age -= 1;
  return age;
}
