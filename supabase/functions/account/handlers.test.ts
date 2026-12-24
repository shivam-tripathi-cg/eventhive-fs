import { describe, expect, it } from 'vitest';
import { handle, type AccountRef, type CodeResult, type Deps, type Guest, type Person, type Purpose, type Unlisted } from './handlers.ts';
import { isValidDob, isValidEmail, isValidGr, isValidPhone, maskEmail, passwordProblem } from './rules.ts';

interface World {
  registry: Record<string, Person>;
  registryEmails: Set<string>;
  profiles: { kind: 'gr' | 'guest'; value: string; userId: string; email: string; blocked: boolean }[];
  accounts: Record<string, AccountRef>;
  codes: Map<string, { hash: string; at: number; attempts: number; used: boolean }>;
  hits: Map<string, number>;
  sent: { to: string; subject: string; text: string }[];
  created: { email: string; password: string; id: string }[];
  deleted: string[];
  passwords: Record<string, string>;
  revoked: string[];
  signups: { userId: string; gr: string }[];
  guests: { userId: string; guest: Guest }[];
  unlisted: { userId: string; person: Unlisted }[];
  badDomains: Set<string>;
  programs: Set<string>;
  verifications: unknown[];
  now: number;
  failMail: boolean;
  failProfile: boolean;
  pending: Promise<unknown>[];
}

const PROGRAM = '11111111-1111-4111-8111-111111111111';

function setup() {
  const w: World = {
    registry: { '123456': { email: 'asha@example.com', isActive: true, claimed: false } },
    registryEmails: new Set(['asha@example.com']),
    profiles: [], accounts: {}, codes: new Map(), hits: new Map(), sent: [], created: [], deleted: [],
    passwords: {}, revoked: [], signups: [], guests: [], unlisted: [], badDomains: new Set(['nowhere.invalid']),
    programs: new Set([PROGRAM]), verifications: [], now: 0, failMail: false, failProfile: false, pending: [],
  };
  let codeCount = 0;
  let userCount = 0;
  const key = (p: Purpose, t: string) => `${p}|${t}`;
  const deps: Deps = {
    captcha: async (token) => token !== 'bad',
    hash: async (t) => `h(${t})`,
    newCode: () => String(++codeCount).repeat(6).slice(0, 6),
    hit: async (bucket, limit) => {
      const n = (w.hits.get(bucket) ?? 0) + 1;
      w.hits.set(bucket, n);
      return n <= limit;
    },
    registryByGr: async (gr) => w.registry[gr] ?? null,
    emailInRegistry: async (e) => w.registryEmails.has(e),
    emailDomainOk: async (domain) => !w.badDomains.has(domain),
    programActive: async (id) => w.programs.has(id),
    resetTarget: async (id) => w.profiles.find((p) => p.kind === id.kind && p.value === id.value) ?? null,
    issueCode: async (p, t, hash) => {
      const old = w.codes.get(key(p, t));
      if (old && w.now - old.at < 60) return 60 - (w.now - old.at);
      w.codes.set(key(p, t), { hash, at: w.now, attempts: 0, used: false });
      return 0;
    },
    dropCode: async (p, t) => { w.codes.delete(key(p, t)); },
    checkCode: async (p, t, hash): Promise<CodeResult> => {
      const c = w.codes.get(key(p, t));
      if (!c || c.used) return 'none';
      if (w.now - c.at > 600) return 'expired';
      if (c.attempts >= 5) return 'locked';
      if (c.hash !== hash) { c.attempts += 1; return c.attempts >= 5 ? 'locked' : 'wrong'; }
      c.used = true;
      return 'ok';
    },
    findAccount: async (e) => w.accounts[e] ?? null,
    createUser: async (email, password) => {
      if (w.accounts[email]) return { error: 'exists' };
      const id = `user-${++userCount}`;
      w.accounts[email] = { userId: id, hasProfile: false, isStaff: false };
      w.created.push({ email, password, id });
      return { id };
    },
    deleteUser: async (id) => {
      w.deleted.push(id);
      for (const [email, a] of Object.entries(w.accounts)) if (a.userId === id) delete w.accounts[email];
    },
    setPassword: async (id, pw) => { w.passwords[id] = pw; },
    revokeSessions: async (id) => { w.revoked.push(id); },
    completeRegistrySignup: async (userId, gr) => {
      if (w.failProfile) throw new Error('db down');
      w.signups.push({ userId, gr });
      w.registry[gr].claimed = true;
    },
    createGuestProfile: async (userId, guest) => {
      if (w.failProfile) throw new Error('db down');
      w.guests.push({ userId, guest });
    },
    createUnlistedProfile: async (userId, person) => {
      if (w.failProfile) throw new Error('db down');
      w.unlisted.push({ userId, person });
    },
    submitVerification: async (v) => { w.verifications.push(v); },
    branding: async () => ({ brand: 'EventHive', support: 'support@eventhive-su.in', siteUrl: 'https://eventhive-su.in' }),
    send: async (m) => {
      if (w.failMail) throw new Error('Brevo 401');
      w.sent.push({ to: m.to, subject: m.subject, text: m.text });
    },
    background: (work) => { w.pending.push(work.catch(() => undefined)); },
  };
  const call = (body: Record<string, unknown>, ip = '1.2.3.4') => handle(deps, { captcha: 'ok', ...body }, ip);
  const flush = () => Promise.all(w.pending);
  const lastCode = () => /Code: (\d{6})/.exec(w.sent.at(-1)?.text ?? '')?.[1] ?? '';
  return { w, call, flush, lastCode };
}

const unlistedBody = (extra: Record<string, unknown> = {}) => ({
  gr: '555555', kind: 'student', fullName: 'Priya Shah', email: 'Priya@Example.com', phone: '98765 43210', dateOfBirth: '2004-02-03',
  gender: 'female', programId: PROGRAM, ...extra,
});

const guestBody = (extra: Record<string, unknown> = {}) => ({
  fullName: 'Ravi Shah', email: 'Ravi@Example.com', phone: '+91 98765 43210', dateOfBirth: '2000-05-06', gender: 'male', ...extra,
});

describe('rules', () => {
  it('checks GR, email, phone and date of birth', () => {
    expect(isValidGr('123456')).toBe(true);
    expect(isValidGr('12345a')).toBe(false);
    expect(isValidEmail('a@b.co')).toBe(true);
    expect(isValidEmail('a@b')).toBe(false);
    for (const bad of ['a@b.c', 'a@@b.com', 'a b@c.com', '.a@b.com', 'a.@b.com', 'a..b@c.com', 'user@domain.c0m', 'user@-domain.com', '@b.com', 'a@b..com', 'plainaddress']) {
      expect(isValidEmail(bad), bad).toBe(false);
    }
    for (const good of ['asha.patel+events@swaminarayan.ac.in', 'a_b-c@sub.example.co.in', "o'neil@example.com", 'X@Y.IO']) {
      expect(isValidEmail(good), good).toBe(true);
    }
    expect(isValidPhone('+91 98765 43210')).toBe(true);
    expect(isValidPhone('abc')).toBe(false);
    expect(isValidDob('2000-05-06')).toBe(true);
    expect(isValidDob('2000-02-30')).toBe(false);
    expect(isValidDob('1900-01-01')).toBe(false);
    expect(isValidDob('2999-01-01')).toBe(false);
  });
  it('rejects weak passwords with a plain reason', () => {
    expect(passwordProblem('short1')).toMatch(/at least 10/);
    expect(passwordProblem('x'.repeat(73))).toMatch(/at most 72/);
    expect(passwordProblem('password123456')).toMatch(/too easy/);
    expect(passwordProblem('Password@123')).toMatch(/too easy/);
    expect(passwordProblem('aaaaaaaaaaaa')).toMatch(/too easy/);
    expect(passwordProblem('1234567890')).toMatch(/too easy/);
    expect(passwordProblem('blue-tiger-4321', { gr: '4321' })).toMatch(/GR number/);
    expect(passwordProblem('ashapatel-2026', { email: 'ashapatel@example.com' })).toMatch(/email name/);
    expect(passwordProblem('adminbluetiger')).toBeNull();
    expect(passwordProblem('correct horse battery')).toBeNull();
  });
  it('masks emails', () => expect(maskEmail('asha@example.com')).toBe('a***@example.com'));
});

describe('every request', () => {
  it('refuses unknown actions without touching anything', async () => {
    const { call, w } = setup();
    expect((await call({ action: 'drop-database' })).status).toBe(400);
    expect(w.hits.size).toBe(0);
  });
  it('refuses a failed security check', async () => {
    const { call, w } = setup();
    const r = await call({ action: 'signup-start', gr: '123456', captcha: 'bad' });
    expect(r.body).toMatchObject({ ok: false, code: 'captcha' });
    expect(w.sent).toHaveLength(0);
  });
  it('limits one address, with room for a shared campus connection', async () => {
    const { call } = setup();
    for (let i = 0; i < 100; i++) expect((await call({ action: 'signup-start', gr: '000000' })).status).toBe(200);
    expect((await call({ action: 'signup-start', gr: '000000' })).status).toBe(429);
    expect((await call({ action: 'signup-start', gr: '000000' }, '9.9.9.9')).status).toBe(200);
  });
  it('ignores non-text input', async () => {
    const { call } = setup();
    expect((await call({ action: 'signup-start', gr: 123456 })).body).toMatchObject({ code: 'invalid' });
  });
});

describe('student sign-up', () => {
  it('says when the GR number is unknown, inactive or already used', async () => {
    const { call, w } = setup();
    expect((await call({ action: 'signup-start', gr: '999999' })).body).toMatchObject({ code: 'not_found' });
    expect((await call({ action: 'signup-start', gr: '12345' })).body).toMatchObject({ code: 'invalid' });
    w.registry['123456'].isActive = false;
    expect((await call({ action: 'signup-start', gr: '123456' })).body).toMatchObject({ code: 'inactive' });
    w.registry['123456'] = { email: 'asha@example.com', isActive: true, claimed: true };
    expect((await call({ action: 'signup-start', gr: '123456' })).body).toMatchObject({ code: 'claimed' });
    expect(w.sent).toHaveLength(0);
  });

  it('emails a code to the registry email only and shows a masked address', async () => {
    const { call, w, lastCode } = setup();
    const r = await call({ action: 'signup-start', gr: ' 123 456 ' });
    expect(r.body).toEqual({ ok: true, email: 'a***@example.com', wait: 60 });
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0].to).toBe('asha@example.com');
    expect(lastCode()).toMatch(/^\d{6}$/);
  });

  it('does not send a second email during the cooldown, but the first code still works', async () => {
    const { call, w, lastCode } = setup();
    await call({ action: 'signup-start', gr: '123456' });
    const code = lastCode();
    const again = await call({ action: 'signup-start', gr: '123456' });
    expect(again.body).toMatchObject({ ok: true });
    expect(w.sent).toHaveLength(1);
    const done = await call({ action: 'signup-finish', gr: '123456', code, password: 'blue tiger jumps high' });
    expect(done.body).toEqual({ ok: true });
  });

  it('lets a new code be sent after the cooldown and the old one stops working', async () => {
    const { call, w, lastCode } = setup();
    await call({ action: 'signup-start', gr: '123456' });
    const first = lastCode();
    w.now = 61;
    await call({ action: 'signup-start', gr: '123456' });
    expect(w.sent).toHaveLength(2);
    const r = await call({ action: 'signup-finish', gr: '123456', code: first, password: 'blue tiger jumps high' });
    expect(r.body).toMatchObject({ code: 'wrong_code' });
  });

  it('stops after five code emails an hour', async () => {
    const { call, w } = setup();
    for (let i = 0; i < 5; i++) { await call({ action: 'signup-start', gr: '123456' }); w.now += 61; }
    expect((await call({ action: 'signup-start', gr: '123456' })).status).toBe(429);
  });

  it('forgets the code when the email could not be sent, so the person can retry at once', async () => {
    const { call, w } = setup();
    w.failMail = true;
    expect((await call({ action: 'signup-start', gr: '123456' })).body).toMatchObject({ code: 'mail_failed' });
    w.failMail = false;
    expect((await call({ action: 'signup-start', gr: '123456' })).body).toMatchObject({ ok: true });
    expect(w.sent).toHaveLength(1);
  });

  it('stops sending when the daily email allowance is used up', async () => {
    const { call, w } = setup();
    w.hits.set('mailDay:h(all)', 280);
    expect((await call({ action: 'signup-start', gr: '123456' })).body).toMatchObject({ code: 'mail_failed' });
    expect(w.sent).toHaveLength(0);
  });

  it('creates the account with the internal login address after a correct code', async () => {
    const { call, w, lastCode } = setup();
    await call({ action: 'signup-start', gr: '123456' });
    const r = await call({ action: 'signup-finish', gr: '123456', code: lastCode(), password: 'blue tiger jumps high' });
    expect(r.body).toEqual({ ok: true });
    expect(w.created).toEqual([{ email: '123456@students.eventhive-su.in', password: 'blue tiger jumps high', id: 'user-1' }]);
    expect(w.signups).toEqual([{ userId: 'user-1', gr: '123456' }]);
  });

  it('keeps the code when the password is weak, so the person can fix it and try again', async () => {
    const { call, w, lastCode } = setup();
    await call({ action: 'signup-start', gr: '123456' });
    const code = lastCode();
    expect((await call({ action: 'signup-finish', gr: '123456', code, password: 'password1234' })).body).toMatchObject({ code: 'weak_password' });
    expect((await call({ action: 'signup-finish', gr: '123456', code, password: 'asha-123456-x' })).body).toMatchObject({ code: 'weak_password' });
    expect((await call({ action: 'signup-finish', gr: '123456', code, password: 'blue tiger jumps high' })).body).toEqual({ ok: true });
    expect(w.created).toHaveLength(1);
  });

  it('locks the code after five wrong tries, even for the right code', async () => {
    const { call, lastCode } = setup();
    await call({ action: 'signup-start', gr: '123456' });
    const code = lastCode();
    for (let i = 0; i < 4; i++) {
      expect((await call({ action: 'signup-finish', gr: '123456', code: '000000', password: 'blue tiger jumps high' })).body).toMatchObject({ code: 'wrong_code' });
    }
    expect((await call({ action: 'signup-finish', gr: '123456', code: '000000', password: 'blue tiger jumps high' })).body).toMatchObject({ code: 'locked_code' });
    expect((await call({ action: 'signup-finish', gr: '123456', code, password: 'blue tiger jumps high' })).body).toMatchObject({ code: 'locked_code' });
  });

  it('expires the code after ten minutes', async () => {
    const { call, w, lastCode } = setup();
    await call({ action: 'signup-start', gr: '123456' });
    w.now = 601;
    expect((await call({ action: 'signup-finish', gr: '123456', code: lastCode(), password: 'blue tiger jumps high' })).body).toMatchObject({ code: 'expired_code' });
  });

  it('refuses a code that was already used', async () => {
    const { call, w, lastCode } = setup();
    await call({ action: 'signup-start', gr: '123456' });
    const code = lastCode();
    await call({ action: 'signup-finish', gr: '123456', code, password: 'blue tiger jumps high' });
    w.registry['123456'].claimed = false;
    expect((await call({ action: 'signup-finish', gr: '123456', code, password: 'blue tiger jumps high' })).body).toMatchObject({ code: 'expired_code' });
  });

  it('removes the login again if linking it to the registry fails', async () => {
    const { call, w, lastCode } = setup();
    await call({ action: 'signup-start', gr: '123456' });
    w.failProfile = true;
    await expect(call({ action: 'signup-finish', gr: '123456', code: lastCode(), password: 'blue tiger jumps high' })).rejects.toThrow('db down');
    expect(w.deleted).toEqual(['user-1']);
    expect(w.accounts['123456@students.eventhive-su.in']).toBeUndefined();
  });

  it('cleans up a half-finished earlier attempt and carries on', async () => {
    const { call, w, lastCode } = setup();
    w.accounts['123456@students.eventhive-su.in'] = { userId: 'orphan', hasProfile: false, isStaff: false };
    await call({ action: 'signup-start', gr: '123456' });
    const r = await call({ action: 'signup-finish', gr: '123456', code: lastCode(), password: 'blue tiger jumps high' });
    expect(r.body).toEqual({ ok: true });
    expect(w.deleted).toEqual(['orphan']);
  });

  it('never deletes a real account while cleaning up', async () => {
    const { call, w, lastCode } = setup();
    w.accounts['123456@students.eventhive-su.in'] = { userId: 'real', hasProfile: true, isStaff: false };
    await call({ action: 'signup-start', gr: '123456' });
    const r = await call({ action: 'signup-finish', gr: '123456', code: lastCode(), password: 'blue tiger jumps high' });
    expect(r.body).toMatchObject({ code: 'claimed' });
    expect(w.deleted).toEqual([]);
  });
});

describe('password reset', () => {
  const withAccount = () => {
    const s = setup();
    s.w.profiles.push({ kind: 'gr', value: '123456', userId: 'u1', email: 'asha@example.com', blocked: false });
    s.w.profiles.push({ kind: 'guest', value: 'ravi@example.com', userId: 'u2', email: 'ravi@example.com', blocked: false });
    return s;
  };

  it('gives the same reply whether or not the account exists, and only emails real ones', async () => {
    const { call, w, flush } = withAccount();
    const real = await call({ action: 'reset-start', identifier: '123456' });
    const fake = await call({ action: 'reset-start', identifier: '654321' });
    const fakeMail = await call({ action: 'reset-start', identifier: 'nobody@example.com' });
    await flush();
    expect(real).toEqual(fake);
    expect(real).toEqual(fakeMail);
    expect(w.sent.map((m) => m.to)).toEqual(['asha@example.com']);
  });

  it('does not email blocked accounts', async () => {
    const { call, w, flush } = withAccount();
    w.profiles[0].blocked = true;
    await call({ action: 'reset-start', identifier: '123456' });
    await flush();
    expect(w.sent).toHaveLength(0);
  });

  it('sets the new password, signs out every device and uses the code only once', async () => {
    const { call, w, flush, lastCode } = withAccount();
    await call({ action: 'reset-start', identifier: '123456' });
    await flush();
    const code = lastCode();
    const r = await call({ action: 'reset-finish', identifier: '123456', code, password: 'blue tiger jumps high' });
    expect(r.body).toEqual({ ok: true });
    expect(w.passwords.u1).toBe('blue tiger jumps high');
    expect(w.revoked).toEqual(['u1']);
    expect((await call({ action: 'reset-finish', identifier: '123456', code, password: 'another long password' })).body).toMatchObject({ code: 'bad_code' });
  });

  it('works for guests with their email', async () => {
    const { call, w, flush, lastCode } = withAccount();
    await call({ action: 'reset-start', identifier: ' Ravi@Example.com ' });
    await flush();
    expect(w.sent[0].to).toBe('ravi@example.com');
    const r = await call({ action: 'reset-finish', identifier: 'ravi@example.com', code: lastCode(), password: 'blue tiger jumps high' });
    expect(r.body).toEqual({ ok: true });
    expect(w.passwords.u2).toBeDefined();
  });

  it('answers every wrong attempt the same way, so nobody can find which accounts exist', async () => {
    const { call, flush } = withAccount();
    await call({ action: 'reset-start', identifier: '123456' });
    await flush();
    const ghost = await call({ action: 'reset-finish', identifier: '654321', code: '111111', password: 'blue tiger jumps high' });
    const wrong = await call({ action: 'reset-finish', identifier: '123456', code: '000000', password: 'blue tiger jumps high' });
    expect(ghost).toEqual(wrong);
    for (let i = 0; i < 6; i++) await call({ action: 'reset-finish', identifier: '123456', code: '000000', password: 'blue tiger jumps high' });
    const locked = await call({ action: 'reset-finish', identifier: '123456', code: '000000', password: 'blue tiger jumps high' });
    expect(locked).toEqual(ghost);
  });

  it('does not change the password for a blocked account even with a valid code', async () => {
    const { call, w, flush, lastCode } = withAccount();
    await call({ action: 'reset-start', identifier: '123456' });
    await flush();
    w.profiles[0].blocked = true;
    const r = await call({ action: 'reset-finish', identifier: '123456', code: lastCode(), password: 'blue tiger jumps high' });
    expect(r.body).toMatchObject({ code: 'bad_code' });
    expect(w.passwords.u1).toBeUndefined();
  });

  it('rejects a weak new password before using the code', async () => {
    const { call, flush, lastCode, w } = withAccount();
    await call({ action: 'reset-start', identifier: '123456' });
    await flush();
    const code = lastCode();
    expect((await call({ action: 'reset-finish', identifier: '123456', code, password: 'password1234' })).body).toMatchObject({ code: 'weak_password' });
    expect((await call({ action: 'reset-finish', identifier: '123456', code, password: 'blue tiger jumps high' })).body).toEqual({ ok: true });
    expect(w.passwords.u1).toBeDefined();
  });

  it('rejects input that is neither a GR number nor an email', async () => {
    const { call } = withAccount();
    expect((await call({ action: 'reset-start', identifier: 'hello' })).body).toMatchObject({ code: 'invalid' });
    expect((await call({ action: 'reset-start', identifier: 'a@b.c' })).body).toMatchObject({ code: 'invalid' });
  });
});

describe('verification request', () => {
  it('stores a valid request and limits repeats per GR number', async () => {
    const { call, w } = setup();
    const body = { action: 'request-verification', gr: '777777', fullName: 'New Student', email: 'New@Example.com', phone: '', message: 'Please add me' };
    expect((await call(body)).body).toEqual({ ok: true });
    expect(w.verifications[0]).toMatchObject({ gr: '777777', email: 'new@example.com' });
    await call(body);
    await call(body);
    expect((await call(body)).status).toBe(429);
  });
  it('checks every field', async () => {
    const { call } = setup();
    const base = { action: 'request-verification', gr: '777777', fullName: 'New Student', email: 'a@b.co' };
    expect((await call({ ...base, gr: '7' })).body).toMatchObject({ code: 'invalid' });
    expect((await call({ ...base, fullName: 'N' })).body).toMatchObject({ code: 'invalid' });
    expect((await call({ ...base, email: 'nope' })).body).toMatchObject({ code: 'invalid_email' });
    expect((await call({ ...base, phone: 'abc' })).body).toMatchObject({ code: 'invalid' });
  });
});

describe('guest sign-up', () => {
  it('sends a code to a new email and creates the account after it is confirmed', async () => {
    const { call, w, flush, lastCode } = setup();
    const start = await call({ action: 'guest-start', ...guestBody() });
    await flush();
    expect(start.body).toEqual({ ok: true, wait: 60 });
    expect(w.sent.map((m) => m.to)).toEqual(['ravi@example.com']);
    const done = await call({ action: 'guest-finish', ...guestBody(), code: lastCode(), password: 'blue tiger jumps high' });
    expect(done.body).toEqual({ ok: true });
    expect(w.created[0]).toMatchObject({ email: 'ravi@example.com' });
    expect(w.guests[0].guest).toMatchObject({ fullName: 'Ravi Shah', email: 'ravi@example.com', gender: 'male' });
  });

  it('gives the same reply for an email that already has an account, and tells only its owner', async () => {
    const { call, w, flush } = setup();
    w.accounts['ravi@example.com'] = { userId: 'x', hasProfile: true, isStaff: false };
    const r = await call({ action: 'guest-start', ...guestBody() });
    await flush();
    expect(r.body).toEqual({ ok: true, wait: 60 });
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0].subject).toMatch(/already have/);
    expect(w.sent[0].text).not.toMatch(/Code:/);
  });

  it('sends students to sign up with their GR number instead', async () => {
    const { call, w, flush } = setup();
    const r = await call({ action: 'guest-start', ...guestBody({ email: 'asha@example.com' }) });
    await flush();
    expect(r.body).toEqual({ ok: true, wait: 60 });
    expect(w.sent[0].subject).toMatch(/GR number/);
    expect(w.sent[0].text).not.toMatch(/Code:/);
  });

  it('refuses bad details and the internal student address', async () => {
    const { call } = setup();
    for (const bad of [{ fullName: 'R' }, { phone: '12' }, { dateOfBirth: '2999-01-01' }, { gender: 'robot' }]) {
      expect((await call({ action: 'guest-start', ...guestBody(bad) })).body).toMatchObject({ ok: false, code: 'invalid' });
    }
    for (const bad of [{ email: 'nope' }, { email: 'a@b.c' }, { email: '123456@students.eventhive-su.in' }]) {
      expect((await call({ action: 'guest-start', ...guestBody(bad) })).body).toMatchObject({ ok: false, code: 'invalid_email' });
    }
  });

  it('answers a wrong code with the generic message', async () => {
    const { call, flush } = setup();
    await call({ action: 'guest-start', ...guestBody() });
    await flush();
    expect((await call({ action: 'guest-finish', ...guestBody(), code: '000000', password: 'blue tiger jumps high' })).body).toMatchObject({ code: 'bad_code' });
  });

  it('removes the login again if saving the profile fails', async () => {
    const { call, w, flush, lastCode } = setup();
    await call({ action: 'guest-start', ...guestBody() });
    await flush();
    w.failProfile = true;
    await expect(call({ action: 'guest-finish', ...guestBody(), code: lastCode(), password: 'blue tiger jumps high' })).rejects.toThrow('db down');
    expect(w.deleted).toEqual(['user-1']);
    expect(w.accounts['ravi@example.com']).toBeUndefined();
  });
});

describe('email must be real', () => {
  it('rejects an email whose domain cannot receive mail, and sends nothing', async () => {
    const { call, w, flush } = setup();
    const guest = await call({ action: 'guest-start', ...guestBody({ email: 'ravi@nowhere.invalid' }) });
    expect(guest.body).toEqual({ ok: false, code: 'invalid_email', message: 'This email is not valid. Check the spelling and try again.' });
    const reset = await call({ action: 'reset-start', identifier: 'ravi@nowhere.invalid' });
    expect(reset.body).toMatchObject({ ok: false, code: 'invalid_email' });
    const verification = await call({ action: 'request-verification', gr: '777777', fullName: 'New Student', email: 'a@nowhere.invalid' });
    expect(verification.body).toMatchObject({ ok: false, code: 'invalid_email' });
    const own = await call({ action: 'new-start', ...unlistedBody({ email: 'p@nowhere.invalid' }) });
    expect(own.body).toMatchObject({ ok: false, code: 'invalid_email' });
    await flush();
    expect(w.sent).toHaveLength(0);
    expect(w.codes.size).toBe(0);
    expect(w.verifications).toHaveLength(0);
  });
  it('does not use up the person\'s code allowance on an invalid email', async () => {
    const { call, w } = setup();
    for (let i = 0; i < 8; i++) await call({ action: 'guest-start', ...guestBody({ email: 'ravi@nowhere.invalid' }) });
    expect([...w.hits.keys()].some((k) => k.startsWith('codes:'))).toBe(false);
  });
  it('still gives a GR number reset the normal reply (no email involved)', async () => {
    const { call } = setup();
    expect((await call({ action: 'reset-start', identifier: '123456' })).body).toEqual({ ok: true, wait: 60 });
  });
});

describe('first screen: GR check', () => {
  it('sends a code when the GR is on the list and has no account yet', async () => {
    const { call, w, lastCode } = setup();
    const r = await call({ action: 'gr-check', gr: ' 123456 ' });
    expect(r.body).toEqual({ ok: true, status: 'signup', email: 'a***@example.com', wait: 60 });
    expect(w.sent.map((m) => m.to)).toEqual(['asha@example.com']);
    expect(lastCode()).toMatch(/^\d{6}$/);
  });
  it('says "account" when the person already signed up, and sends nothing', async () => {
    const { call, w } = setup();
    w.registry['123456'].claimed = true;
    expect((await call({ action: 'gr-check', gr: '123456' })).body).toEqual({ ok: true, status: 'account' });
    expect(w.sent).toHaveLength(0);
  });
  it('says "unknown" when the GR is not on the list, and sends nothing', async () => {
    const { call, w } = setup();
    expect((await call({ action: 'gr-check', gr: '555555' })).body).toEqual({ ok: true, status: 'unknown' });
    expect(w.sent).toHaveLength(0);
  });
  it('says "account" for someone who made their own account earlier, and "unknown" for a leftover login with no profile', async () => {
    const { call, w } = setup();
    w.accounts['555555@students.eventhive-su.in'] = { userId: 'own', hasProfile: true, isStaff: false };
    expect((await call({ action: 'gr-check', gr: '555555' })).body).toMatchObject({ status: 'account' });
    w.accounts['666666@students.eventhive-su.in'] = { userId: 'orphan', hasProfile: false, isStaff: false };
    expect((await call({ action: 'gr-check', gr: '666666' })).body).toMatchObject({ status: 'unknown' });
  });
  it('refuses inactive records and bad GR numbers', async () => {
    const { call, w } = setup();
    w.registry['123456'].isActive = false;
    expect((await call({ action: 'gr-check', gr: '123456' })).body).toMatchObject({ code: 'inactive' });
    expect((await call({ action: 'gr-check', gr: '12' })).body).toMatchObject({ code: 'invalid' });
  });
  it('reports a mail failure and lets the person retry at once', async () => {
    const { call, w } = setup();
    w.failMail = true;
    expect((await call({ action: 'gr-check', gr: '123456' })).body).toMatchObject({ code: 'mail_failed' });
    w.failMail = false;
    expect((await call({ action: 'gr-check', gr: '123456' })).body).toMatchObject({ status: 'signup' });
  });
  it('leads straight into the normal sign-up finish', async () => {
    const { call, lastCode, w } = setup();
    await call({ action: 'gr-check', gr: '123456' });
    const done = await call({ action: 'signup-finish', gr: '123456', code: lastCode(), password: 'blue tiger jumps high' });
    expect(done.body).toEqual({ ok: true });
    expect(w.signups).toHaveLength(1);
  });
});

describe('sign-up for someone not on the list', () => {
  it('sends the code to the typed email and creates the account with the typed details', async () => {
    const { call, w, lastCode } = setup();
    const start = await call({ action: 'new-start', ...unlistedBody() });
    expect(start.body).toEqual({ ok: true, wait: 60 });
    expect(w.sent.map((m) => m.to)).toEqual(['priya@example.com']);
    const done = await call({ action: 'new-finish', ...unlistedBody(), code: lastCode(), password: 'blue tiger jumps high' });
    expect(done.body).toEqual({ ok: true });
    expect(w.created[0]).toMatchObject({ email: '555555@students.eventhive-su.in' });
    expect(w.unlisted[0].person).toMatchObject({ gr: '555555', kind: 'student', fullName: 'Priya Shah', email: 'priya@example.com', programId: PROGRAM });
  });
  it('faculty do not need a program', async () => {
    const { call, w, lastCode } = setup();
    expect((await call({ action: 'new-start', ...unlistedBody({ kind: 'faculty', programId: '' }) })).body).toMatchObject({ ok: true });
    await call({ action: 'new-finish', ...unlistedBody({ kind: 'faculty', programId: '' }), code: lastCode(), password: 'blue tiger jumps high' });
    expect(w.unlisted[0].person).toMatchObject({ kind: 'faculty', programId: '' });
  });
  it('checks every detail', async () => {
    const { call, w } = setup();
    for (const bad of [{ kind: 'robot' }, { gr: '12' }, { fullName: 'P' }, { phone: '1' }, { dateOfBirth: '2999-01-01' }, { gender: 'x' }, { programId: 'not-a-uuid' }, { programId: '' }]) {
      expect((await call({ action: 'new-start', ...unlistedBody(bad) })).body, JSON.stringify(bad)).toMatchObject({ ok: false, code: 'invalid' });
    }
    expect((await call({ action: 'new-start', ...unlistedBody({ email: 'nope' }) })).body).toMatchObject({ code: 'invalid_email' });
    w.programs.clear();
    expect((await call({ action: 'new-start', ...unlistedBody() })).body).toMatchObject({ code: 'invalid' });
    expect(w.sent).toHaveLength(0);
  });
  it('refuses a GR that is on the list, one that already has an account, and an email that is on the list', async () => {
    const { call, w } = setup();
    expect((await call({ action: 'new-start', ...unlistedBody({ gr: '123456' }) })).body).toMatchObject({ code: 'listed' });
    w.accounts['555555@students.eventhive-su.in'] = { userId: 'x', hasProfile: true, isStaff: false };
    expect((await call({ action: 'new-start', ...unlistedBody() })).body).toMatchObject({ code: 'claimed' });
    delete w.accounts['555555@students.eventhive-su.in'];
    expect((await call({ action: 'new-start', ...unlistedBody({ email: 'asha@example.com' }) })).body).toMatchObject({ code: 'email_listed' });
    expect(w.sent).toHaveLength(0);
  });
  it('a code for one email cannot be used with another email', async () => {
    const { call, lastCode } = setup();
    await call({ action: 'new-start', ...unlistedBody() });
    const r = await call({ action: 'new-finish', ...unlistedBody({ email: 'other@example.com' }), code: lastCode(), password: 'blue tiger jumps high' });
    expect(r.body).toMatchObject({ code: 'expired_code' });
  });
  it('keeps the code when the password is weak, and locks after five wrong tries', async () => {
    const { call, w, lastCode } = setup();
    await call({ action: 'new-start', ...unlistedBody() });
    const code = lastCode();
    expect((await call({ action: 'new-finish', ...unlistedBody(), code, password: 'password1234' })).body).toMatchObject({ code: 'weak_password' });
    for (let i = 0; i < 5; i++) await call({ action: 'new-finish', ...unlistedBody(), code: '000000', password: 'blue tiger jumps high' });
    expect((await call({ action: 'new-finish', ...unlistedBody(), code, password: 'blue tiger jumps high' })).body).toMatchObject({ code: 'locked_code' });
    expect(w.created).toHaveLength(0);
  });
  it('a GR added to the list in the meantime is refused at the end', async () => {
    const { call, w, lastCode } = setup();
    await call({ action: 'new-start', ...unlistedBody() });
    w.registry['555555'] = { email: 'late@example.com', isActive: true, claimed: false };
    const r = await call({ action: 'new-finish', ...unlistedBody(), code: lastCode(), password: 'blue tiger jumps high' });
    expect(r.body).toMatchObject({ code: 'listed' });
    expect(w.created).toHaveLength(0);
  });
  it('removes the login again if saving the profile fails, and cleans up a leftover login first', async () => {
    const { call, w, lastCode } = setup();
    w.accounts['555555@students.eventhive-su.in'] = { userId: 'orphan', hasProfile: false, isStaff: false };
    await call({ action: 'new-start', ...unlistedBody() });
    w.failProfile = true;
    await expect(call({ action: 'new-finish', ...unlistedBody(), code: lastCode(), password: 'blue tiger jumps high' })).rejects.toThrow('db down');
    expect(w.deleted).toEqual(['orphan', 'user-1']);
    expect(w.accounts['555555@students.eventhive-su.in']).toBeUndefined();
  });
});
