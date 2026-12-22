// Sign-up, password reset and verification requests. No Deno or network code here, so vitest can test it.
// Everything that touches the outside world comes in through `Deps`.
import {
  GR_LOGIN_DOMAIN, grLoginEmail, isValidCode, isValidDob, isValidEmail, isValidGr, isValidName,
  isValidPhone, maskEmail, normalizeEmail, normalizeGr, passwordProblem,
} from './rules.ts';
import { alreadyRegisteredMail, resetCodeMail, signupCodeMail, useGrMail, type Branding, type Mail } from './mail.ts';

export type Purpose = 'signup' | 'guest' | 'reset';
export type CodeResult = 'ok' | 'wrong' | 'expired' | 'locked' | 'none';
export type Identifier = { kind: 'gr' | 'guest'; value: string };
export interface Person { email: string; isActive: boolean; claimed: boolean }
export interface AccountRef { userId: string; hasProfile: boolean; isStaff: boolean }
export interface Guest { fullName: string; email: string; phone: string; dateOfBirth: string; gender: string }
export interface Verification { gr: string; fullName: string; email: string; phone: string; message: string }

export interface Deps {
  captcha(token: string, ip: string): Promise<boolean>;
  /** Keyed hash (HMAC with OTP_PEPPER). */
  hash(text: string): Promise<string>;
  newCode(): string;
  hit(bucket: string, limit: number, windowSeconds: number): Promise<boolean>;
  registryByGr(gr: string): Promise<Person | null>;
  emailInRegistry(email: string): Promise<boolean>;
  resetTarget(id: Identifier): Promise<{ userId: string; email: string; blocked: boolean } | null>;
  issueCode(purpose: Purpose, target: string, codeHash: string): Promise<number>;
  dropCode(purpose: Purpose, target: string): Promise<void>;
  checkCode(purpose: Purpose, target: string, codeHash: string): Promise<CodeResult>;
  findAccount(email: string): Promise<AccountRef | null>;
  createUser(email: string, password: string): Promise<{ id: string } | { error: 'exists' | 'weak' }>;
  deleteUser(userId: string): Promise<void>;
  setPassword(userId: string, password: string): Promise<void>;
  revokeSessions(userId: string): Promise<void>;
  completeRegistrySignup(userId: string, gr: string): Promise<void>;
  createGuestProfile(userId: string, guest: Guest): Promise<void>;
  submitVerification(v: Verification): Promise<void>;
  branding(): Promise<Branding>;
  send(mail: Mail): Promise<void>;
  /** Runs work after the reply is sent, so reply time does not reveal whether an account exists. */
  background(work: Promise<unknown>): void;
}

export interface Reply { status: number; body: Record<string, unknown> }

/** [hits allowed, window in seconds] */
export const LIMITS = {
  ip: [100, 600], // generous: a whole campus Wi-Fi can share one address
  codes: [5, 3600], // code emails per person
  finish: [20, 3600], // code attempts per person
  verification: [3, 86400],
  mailDay: [280, 86400], // Brevo free plan allows 300 a day
} as const;

const ok = (data: Record<string, unknown> = {}): Reply => ({ status: 200, body: { ok: true, ...data } });
const fail = (code: string, message: string, status = 200): Reply => ({ status, body: { ok: false, code, message } });
const tooMany = () => fail('too_many', 'Too many attempts. Please wait a while and try again.', 429);
const badCode = () => fail('bad_code', 'That code is not valid. Check it, or request a new one.');
const claimed = () => fail('claimed', 'An account already exists. Log in, or use "Forgot password".');

const str = (v: unknown, max = 600): string => (typeof v === 'string' && v.length <= max ? v : '');

async function limit(d: Deps, name: keyof typeof LIMITS, key: string, scope: string = name): Promise<boolean> {
  const [hits, seconds] = LIMITS[name];
  return d.hit(`${scope}:${await d.hash(key)}`, hits, seconds);
}

const codeHash = (d: Deps, purpose: Purpose, target: string, code: string) => d.hash(`${purpose}|${target}|${code}`);

type Sent = { state: 'sent'; wait: number } | { state: 'limited' } | { state: 'mail_failed' };

async function sendCode(d: Deps, purpose: Purpose, target: string, to: string,
  template: (b: Branding, to: string, code: string) => Mail): Promise<Sent> {
  if (!(await limit(d, 'codes', target, `codes:${purpose}`))) return { state: 'limited' };
  const code = d.newCode();
  const wait = await d.issueCode(purpose, target, await codeHash(d, purpose, target, code));
  if (wait > 0) return { state: 'sent', wait }; // the code sent a moment ago still works
  try {
    if (!(await limit(d, 'mailDay', 'all'))) throw new Error('Daily email limit reached');
    await d.send(template(await d.branding(), to, code));
  } catch (e) {
    await d.dropCode(purpose, target); // so "resend" is not blocked by a code nobody received
    console.error('mail failed', e instanceof Error ? e.message : e);
    return { state: 'mail_failed' };
  }
  return { state: 'sent', wait: 60 };
}

function parseIdentifier(raw: string): Identifier | null {
  const gr = normalizeGr(raw);
  if (isValidGr(gr)) return { kind: 'gr', value: gr };
  const email = normalizeEmail(raw);
  return isValidEmail(email) ? { kind: 'guest', value: email } : null;
}

async function signupStart(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const gr = normalizeGr(str(body.gr, 20));
  if (!isValidGr(gr)) return fail('invalid', 'GR number must be exactly 6 digits.');
  const person = await d.registryByGr(gr);
  if (!person) return fail('not_found', 'This GR number is not in the university list yet.');
  if (!person.isActive) return fail('inactive', 'This record is not active. Please contact support.');
  if (person.claimed) return claimed();
  const sent = await sendCode(d, 'signup', gr, person.email, signupCodeMail);
  if (sent.state === 'limited') return tooMany();
  if (sent.state === 'mail_failed') return fail('mail_failed', 'We could not send the email. Please try again in a few minutes.');
  return ok({ email: maskEmail(person.email), wait: sent.wait });
}

async function signupFinish(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const gr = normalizeGr(str(body.gr, 20));
  const code = str(body.code, 6);
  const password = str(body.password);
  if (!isValidGr(gr) || !isValidCode(code)) return fail('invalid', 'Enter the 6-digit code.');
  if (!(await limit(d, 'finish', gr, 'finish:signup'))) return tooMany();
  const person = await d.registryByGr(gr);
  if (!person || !person.isActive) return fail('not_found', 'This GR number cannot sign up.');
  if (person.claimed) return claimed();
  const weak = passwordProblem(password, { gr, email: person.email });
  if (weak) return fail('weak_password', weak);

  const result = await d.checkCode('signup', gr, await codeHash(d, 'signup', gr, code));
  if (result === 'wrong') return fail('wrong_code', 'That code is not correct.');
  if (result === 'locked') return fail('locked_code', 'Too many wrong tries. Request a new code.');
  if (result !== 'ok') return fail('expired_code', 'That code has expired. Request a new one.');

  const login = grLoginEmail(gr);
  let created = await d.createUser(login, password);
  if ('error' in created && created.error === 'exists') {
    // A half-finished earlier attempt can leave a login with no profile. Remove it and try once more.
    const old = await d.findAccount(login);
    if (!old || old.hasProfile || old.isStaff) return claimed();
    await d.deleteUser(old.userId);
    created = await d.createUser(login, password);
  }
  if ('error' in created) {
    return created.error === 'weak' ? fail('weak_password', 'Choose a stronger password.') : claimed();
  }
  try {
    await d.completeRegistrySignup(created.id, gr);
  } catch (e) {
    await d.deleteUser(created.id);
    throw e;
  }
  return ok();
}

async function resetStart(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const id = parseIdentifier(str(body.identifier, 200));
  if (!id) return fail('invalid', 'Enter your 6-digit GR number or your email.');
  if (!(await limit(d, 'codes', id.value, 'reset-request'))) return tooMany();
  // Same reply whether or not the account exists.
  d.background((async () => {
    const target = await d.resetTarget(id);
    if (target && !target.blocked) await sendCode(d, 'reset', id.value, target.email, resetCodeMail);
  })());
  return ok({ wait: 60 });
}

async function resetFinish(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const id = parseIdentifier(str(body.identifier, 200));
  const code = str(body.code, 6);
  const password = str(body.password);
  if (!id || !isValidCode(code)) return fail('invalid', 'Enter the 6-digit code.');
  if (!(await limit(d, 'finish', id.value, 'finish:reset'))) return tooMany();
  const weak = passwordProblem(password, id.kind === 'gr' ? { gr: id.value } : { email: id.value });
  if (weak) return fail('weak_password', weak);
  if ((await d.checkCode('reset', id.value, await codeHash(d, 'reset', id.value, code))) !== 'ok') return badCode();
  const target = await d.resetTarget(id);
  if (!target || target.blocked) return badCode();
  await d.setPassword(target.userId, password);
  await d.revokeSessions(target.userId);
  return ok();
}

async function requestVerification(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const v: Verification = {
    gr: normalizeGr(str(body.gr, 20)),
    fullName: str(body.fullName, 120).trim(),
    email: normalizeEmail(str(body.email, 200)),
    phone: str(body.phone, 20).trim(),
    message: str(body.message, 500).trim(),
  };
  if (!isValidGr(v.gr)) return fail('invalid', 'GR number must be exactly 6 digits.');
  if (!isValidName(v.fullName)) return fail('invalid', 'Enter your full name.');
  if (!isValidEmail(v.email)) return fail('invalid', 'Enter a valid email.');
  if (v.phone && !isValidPhone(v.phone)) return fail('invalid', 'Enter a valid phone number.');
  if (!(await limit(d, 'verification', v.gr))) return tooMany();
  await d.submitVerification(v);
  return ok();
}

function readGuest(body: Record<string, unknown>): Guest | string {
  const g: Guest = {
    fullName: str(body.fullName, 120).trim(),
    email: normalizeEmail(str(body.email, 200)),
    phone: str(body.phone, 20).trim(),
    dateOfBirth: str(body.dateOfBirth, 10),
    gender: str(body.gender, 10),
  };
  if (!isValidName(g.fullName)) return 'Enter your full name.';
  if (!isValidEmail(g.email) || g.email.endsWith(`@${GR_LOGIN_DOMAIN}`)) return 'Enter a valid email.';
  if (!isValidPhone(g.phone)) return 'Enter a valid phone number.';
  if (!isValidDob(g.dateOfBirth)) return 'Enter a valid date of birth.';
  if (!['male', 'female', 'other'].includes(g.gender)) return 'Select your gender.';
  return g;
}

async function guestStart(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const g = readGuest(body);
  if (typeof g === 'string') return fail('invalid', g);
  if (!(await limit(d, 'codes', g.email, 'guest-request'))) return tooMany();
  // Same reply for every email. Only the owner of the inbox learns whether an account exists.
  d.background((async () => {
    const notice = (await d.findAccount(g.email)) ? alreadyRegisteredMail
      : (await d.emailInRegistry(g.email)) ? useGrMail : null;
    if (!notice) return sendCode(d, 'guest', g.email, g.email, signupCodeMail);
    if ((await d.hit(`notice:${await d.hash(g.email)}`, 1, 60)) && (await limit(d, 'mailDay', 'all'))) {
      await d.send(notice(await d.branding(), g.email));
    }
  })());
  return ok({ wait: 60 });
}

async function guestFinish(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const g = readGuest(body);
  if (typeof g === 'string') return fail('invalid', g);
  const code = str(body.code, 6);
  const password = str(body.password);
  if (!isValidCode(code)) return fail('invalid', 'Enter the 6-digit code.');
  if (!(await limit(d, 'finish', g.email, 'finish:guest'))) return tooMany();
  const weak = passwordProblem(password, { email: g.email });
  if (weak) return fail('weak_password', weak);
  if ((await d.checkCode('guest', g.email, await codeHash(d, 'guest', g.email, code))) !== 'ok') return badCode();
  const created = await d.createUser(g.email, password);
  if ('error' in created) {
    return created.error === 'weak' ? fail('weak_password', 'Choose a stronger password.') : claimed();
  }
  try {
    await d.createGuestProfile(created.id, g);
  } catch (e) {
    await d.deleteUser(created.id);
    throw e;
  }
  return ok();
}

const ACTIONS: Record<string, (d: Deps, body: Record<string, unknown>) => Promise<Reply>> = {
  'signup-start': signupStart,
  'signup-finish': signupFinish,
  'reset-start': resetStart,
  'reset-finish': resetFinish,
  'request-verification': requestVerification,
  'guest-start': guestStart,
  'guest-finish': guestFinish,
};

export async function handle(d: Deps, raw: unknown, ip: string): Promise<Reply> {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const action = str(body.action, 40);
  if (!Object.hasOwn(ACTIONS, action)) return fail('invalid', 'Unknown request.', 400);
  if (!(await limit(d, 'ip', ip))) return tooMany();
  const token = str(body.captcha, 4096);
  if (!token || !(await d.captcha(token, ip))) return fail('captcha', 'Please complete the security check and try again.');
  return ACTIONS[action](d, body);
}
