// Sign-up, password reset and verification requests. No Deno or network code here, so vitest can test it.
// Everything that touches the outside world comes in through `Deps`.
import {
  GR_LOGIN_DOMAIN, emailDomain, grLoginEmail, isValidCode, isValidDob, isValidEmail, isValidGr, isValidName,
  isValidPhone, isValidUuid, maskEmail, normalizeEmail, normalizeGr, passwordProblem,
} from './rules.ts';
import { alreadyRegisteredMail, resetCodeMail, signupCodeMail, useGrMail, type Branding, type Mail } from './mail.ts';

export type Purpose = 'signup' | 'guest' | 'reset' | 'self';
export type CodeResult = 'ok' | 'wrong' | 'expired' | 'locked' | 'none';
export type Identifier = { kind: 'gr' | 'guest'; value: string };
export interface Person { email: string; isActive: boolean; claimed: boolean }
export interface AccountRef { userId: string; hasProfile: boolean; isStaff: boolean }
export interface Guest { fullName: string; email: string; phone: string; dateOfBirth: string; gender: string }
/** Someone whose GR number is not on the university list and who typed their own details. */
export interface Unlisted { gr: string; kind: 'student' | 'faculty'; fullName: string; email: string; phone: string; dateOfBirth: string; gender: string; programId: string }
export interface Verification { gr: string; fullName: string; email: string; phone: string; message: string }

export interface Deps {
  captcha(token: string, ip: string): Promise<boolean>;
  /** Keyed hash (HMAC with OTP_PEPPER). */
  hash(text: string): Promise<string>;
  newCode(): string;
  hit(bucket: string, limit: number, windowSeconds: number): Promise<boolean>;
  registryByGr(gr: string): Promise<Person | null>;
  emailInRegistry(email: string): Promise<boolean>;
  /** True when the email's domain can receive mail (it has mail servers). */
  emailDomainOk(domain: string): Promise<boolean>;
  programActive(id: string): Promise<boolean>;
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
  createUnlistedProfile(userId: string, person: Unlisted): Promise<void>;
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

const INVALID_EMAIL = 'This email is not valid. Check the spelling and try again.';
const invalidEmail = () => fail('invalid_email', INVALID_EMAIL);

const str = (v: unknown, max = 600): string => (typeof v === 'string' && v.length <= max ? v : '');

async function limit(d: Deps, name: keyof typeof LIMITS, key: string, scope: string = name): Promise<boolean> {
  const [hits, seconds] = LIMITS[name];
  return d.hit(`${scope}:${await d.hash(key)}`, hits, seconds);
}

const codeHash = (d: Deps, purpose: Purpose, target: string, code: string) => d.hash(`${purpose}|${target}|${code}`);

/** True when the email looks right and its domain can receive mail. The inbox itself cannot be checked without sending. */
async function emailLooksReal(d: Deps, email: string): Promise<boolean> {
  return isValidEmail(email) && (await d.emailDomainOk(emailDomain(email)));
}

function codeProblem(result: CodeResult): Reply | null {
  if (result === 'ok') return null;
  if (result === 'wrong') return fail('wrong_code', 'That code is not correct.');
  if (result === 'locked') return fail('locked_code', 'Too many wrong tries. Request a new code.');
  return fail('expired_code', 'That code has expired. Request a new one.');
}

/** Creates the login for a GR number. A half-finished earlier attempt can leave a login with no profile: remove it and try once more. */
async function createGrLogin(d: Deps, gr: string, password: string): Promise<{ id: string } | Reply> {
  const login = grLoginEmail(gr);
  let created = await d.createUser(login, password);
  if ('error' in created && created.error === 'exists') {
    const old = await d.findAccount(login);
    if (!old || old.hasProfile || old.isStaff) return claimed();
    await d.deleteUser(old.userId);
    created = await d.createUser(login, password);
  }
  if ('error' in created) return created.error === 'weak' ? fail('weak_password', 'Choose a stronger password.') : claimed();
  return created;
}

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

  const problem = codeProblem(await d.checkCode('signup', gr, await codeHash(d, 'signup', gr, code)));
  if (problem) return problem;

  const created = await createGrLogin(d, gr, password);
  if ('status' in created) return created;
  try {
    await d.completeRegistrySignup(created.id, gr);
  } catch (e) {
    await d.deleteUser(created.id);
    throw e;
  }
  return ok();
}

/** The first screen of log in / sign up: what should happen for this GR number? */
async function grCheck(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const gr = normalizeGr(str(body.gr, 20));
  if (!isValidGr(gr)) return fail('invalid', 'GR number must be exactly 6 digits.');
  const person = await d.registryByGr(gr);
  if (!person) {
    // Not on the list: either they already made their own account, or they need to create one.
    const own = await d.findAccount(grLoginEmail(gr));
    return ok({ status: own?.hasProfile ? 'account' : 'unknown' });
  }
  if (!person.isActive) return fail('inactive', 'This record is not active. Please contact support.');
  if (person.claimed) return ok({ status: 'account' });
  const sent = await sendCode(d, 'signup', gr, person.email, signupCodeMail);
  if (sent.state === 'limited') return tooMany();
  if (sent.state === 'mail_failed') return fail('mail_failed', 'We could not send the email. Please try again in a few minutes.');
  return ok({ status: 'signup', email: maskEmail(person.email), wait: sent.wait });
}

function readUnlisted(body: Record<string, unknown>): Unlisted | string {
  const kind = str(body.kind, 10);
  const u: Unlisted = {
    gr: normalizeGr(str(body.gr, 20)),
    kind: kind === 'faculty' ? 'faculty' : 'student',
    fullName: str(body.fullName, 120).trim(),
    email: normalizeEmail(str(body.email, 200)),
    phone: str(body.phone, 20).trim(),
    dateOfBirth: str(body.dateOfBirth, 10),
    gender: str(body.gender, 10),
    programId: str(body.programId, 40),
  };
  if (!['student', 'faculty'].includes(kind)) return 'Select whether you are a student or faculty.';
  if (!isValidGr(u.gr)) return 'GR number must be exactly 6 digits.';
  if (!isValidName(u.fullName)) return 'Enter your full name.';
  if (!isValidEmail(u.email)) return INVALID_EMAIL;
  if (!isValidPhone(u.phone)) return 'Enter a valid phone number.';
  if (!isValidDob(u.dateOfBirth)) return 'Enter a valid date of birth.';
  if (!['male', 'female', 'other'].includes(u.gender)) return 'Select your gender.';
  if (u.kind === 'student' && !isValidUuid(u.programId)) return 'Select your program.';
  if (u.kind === 'faculty') u.programId = '';
  return u;
}

/** Someone not on the list must still prove they own the email they typed. */
async function newStart(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const u = readUnlisted(body);
  if (typeof u === 'string') return fail(u === INVALID_EMAIL ? 'invalid_email' : 'invalid', u);
  if (!(await emailLooksReal(d, u.email))) return invalidEmail();
  if (await d.registryByGr(u.gr)) return fail('listed', 'This GR number is on the university list. Go back and use the GR number sign-in.');
  if ((await d.findAccount(grLoginEmail(u.gr)))?.hasProfile) return claimed();
  if (await d.emailInRegistry(u.email)) return fail('email_listed', 'This email is already on the university list under a GR number. Check your GR number and try again.');
  if (u.kind === 'student' && !(await d.programActive(u.programId))) return fail('invalid', 'Select your program.');
  const sent = await sendCode(d, 'self', `${u.gr}|${u.email}`, u.email, signupCodeMail);
  if (sent.state === 'limited') return tooMany();
  if (sent.state === 'mail_failed') return fail('mail_failed', 'We could not send the email. Please try again in a few minutes.');
  return ok({ wait: sent.wait });
}

async function newFinish(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const u = readUnlisted(body);
  if (typeof u === 'string') return fail(u === INVALID_EMAIL ? 'invalid_email' : 'invalid', u);
  const code = str(body.code, 6);
  const password = str(body.password);
  if (!isValidCode(code)) return fail('invalid', 'Enter the 6-digit code.');
  if (!(await limit(d, 'finish', u.gr, 'finish:self'))) return tooMany();
  const weak = passwordProblem(password, { gr: u.gr, email: u.email });
  if (weak) return fail('weak_password', weak);
  if (await d.registryByGr(u.gr)) return fail('listed', 'This GR number is on the university list. Go back and use the GR number sign-in.');
  const problem = codeProblem(await d.checkCode('self', `${u.gr}|${u.email}`, await codeHash(d, 'self', `${u.gr}|${u.email}`, code)));
  if (problem) return problem;
  const created = await createGrLogin(d, u.gr, password);
  if ('status' in created) return created;
  try {
    await d.createUnlistedProfile(created.id, u);
  } catch (e) {
    await d.deleteUser(created.id);
    throw e;
  }
  return ok();
}

async function resetStart(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const id = parseIdentifier(str(body.identifier, 200));
  if (!id) return fail('invalid', 'Enter your 6-digit GR number, or your email if you are a guest.');
  if (id.kind === 'guest' && !(await emailLooksReal(d, id.value))) return invalidEmail();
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
  if (!(await emailLooksReal(d, v.email))) return invalidEmail();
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
  if (!isValidEmail(g.email) || g.email.endsWith(`@${GR_LOGIN_DOMAIN}`)) return INVALID_EMAIL;
  if (!isValidPhone(g.phone)) return 'Enter a valid phone number.';
  if (!isValidDob(g.dateOfBirth)) return 'Enter a valid date of birth.';
  if (!['male', 'female', 'other'].includes(g.gender)) return 'Select your gender.';
  return g;
}

async function guestStart(d: Deps, body: Record<string, unknown>): Promise<Reply> {
  const g = readGuest(body);
  if (typeof g === 'string') return fail(g === INVALID_EMAIL ? 'invalid_email' : 'invalid', g);
  if (!(await emailLooksReal(d, g.email))) return invalidEmail();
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
  if (typeof g === 'string') return fail(g === INVALID_EMAIL ? 'invalid_email' : 'invalid', g);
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
  'gr-check': grCheck,
  'signup-start': signupStart,
  'new-start': newStart,
  'new-finish': newFinish,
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
