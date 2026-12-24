// Edge Function "account": one function for sign-up, password reset and verification requests.
// verify_jwt is off because visitors are not logged in yet. Every request must pass Turnstile and rate limits.
import { createClient } from '@supabase/supabase-js';
import { corsHeaders } from '@supabase/supabase-js/cors';
import { handle, type Deps } from './handlers.ts';

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined;

const SITE = 'https://eventhive-su.in';
const SENDER = 'noreply@eventhive-su.in';
const ALLOWED_ORIGINS = [
  /^https:\/\/(www\.)?eventhive-su\.in$/,
  /^https:\/\/([a-z0-9-]+-)?eventhive-web\.shivam-tripathi-cg\.workers\.dev$/,
  /^http:\/\/localhost:5173$/,
];

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing secret ${name}`);
  return value;
}

// New projects provide SUPABASE_SECRET_KEYS; the old service_role variable is the fallback.
function secretKey(): string {
  const key = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default;
  return key ?? env('SUPABASE_SERVICE_ROLE_KEY');
}

// Does this domain have mail servers? Asked through Cloudflare's public DNS over HTTPS. Answers are remembered for a while.
const dnsCache = new Map<string, { ok: boolean; until: number }>();
async function domainCanReceiveMail(domain: string): Promise<boolean> {
  const cached = dnsCache.get(domain);
  if (cached && cached.until > Date.now()) return cached.ok;
  const ask = async (type: 'MX' | 'A') => {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`, {
      headers: { accept: 'application/dns-json' },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(`DNS lookup answered ${res.status}`);
    const json = await res.json() as { Status: number; Answer?: { data?: string }[] };
    return { found: json.Status === 0, answers: json.Answer ?? [] };
  };
  try {
    const mx = await ask('MX');
    // "0 ." is a "this domain accepts no mail" notice. A domain with no MX but an address record still receives mail.
    let ok = mx.found && mx.answers.some((a) => (a.data ?? '').trim() !== '0 .');
    if (!ok && mx.found && mx.answers.length === 0) {
      const a = await ask('A');
      ok = a.found && a.answers.length > 0;
    }
    dnsCache.set(domain, { ok, until: Date.now() + (ok ? 3_600_000 : 600_000) });
    return ok;
  } catch (e) {
    console.error('DNS check failed, letting the email through', e instanceof Error ? e.message : e);
    return true; // a DNS outage must not stop everyone from signing up
  }
}

async function makeDeps(): Promise<Deps> {
  const brevoKey = env('BREVO_API_KEY');
  const turnstileSecret = env('TURNSTILE_SECRET_KEY');
  const encoder = new TextEncoder();
  const pepper = await crypto.subtle.importKey('raw', encoder.encode(env('OTP_PEPPER')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const db = createClient(env('SUPABASE_URL'), secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });

  const check = <T>(label: string, res: { data: T; error: { message: string } | null }): T => {
    if (res.error) throw new Error(`${label}: ${res.error.message}`);
    return res.data;
  };
  const rpc = async <T>(fn: string, args: Record<string, unknown>) => check(fn, await db.rpc(fn, args)) as T;

  return {
    async captcha(token, ip) {
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret: turnstileSecret, response: token, ...(ip === 'unknown' ? {} : { remoteip: ip }) }),
      });
      return (await res.json()).success === true;
    },
    async hash(text) {
      const sig = await crypto.subtle.sign('HMAC', pepper, encoder.encode(text));
      return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
    },
    newCode() {
      const n = new Uint32Array(1);
      do crypto.getRandomValues(n); while (n[0] >= 4_294_000_000); // keeps every code equally likely
      return String(n[0] % 1_000_000).padStart(6, '0');
    },
    hit: (bucket, limit, seconds) => rpc<boolean>('hit_rate_limit', { p_bucket: bucket, p_limit: limit, p_window_seconds: seconds }),
    async registryByGr(gr) {
      const row = check('registry', await db.from('registry_people').select('email, is_active, claimed_by').eq('gr_number', gr).maybeSingle());
      return row ? { email: row.email, isActive: row.is_active, claimed: row.claimed_by !== null } : null;
    },
    async emailInRegistry(email) {
      return check('registry', await db.from('registry_people').select('id').eq('email', email).limit(1))!.length > 0;
    },
    emailDomainOk: domainCanReceiveMail,
    async programActive(id) {
      return check('programs', await db.from('programs').select('id').eq('id', id).eq('is_active', true).maybeSingle()) !== null;
    },
    async resetTarget(id) {
      let query = db.from('profiles').select('user_id, email, is_active, blocked_at');
      query = id.kind === 'gr' ? query.eq('gr_number', id.value) : query.eq('email', id.value).eq('account_type', 'guest');
      const row = check('profile', await query.limit(1).maybeSingle());
      return row?.email ? { userId: row.user_id, email: row.email, blocked: !row.is_active || row.blocked_at !== null } : null;
    },
    issueCode: (purpose, target, hash) => rpc<number>('issue_code', { p_purpose: purpose, p_target: target, p_code_hash: hash }),
    async dropCode(purpose, target) {
      check('codes', await db.from('signup_codes').delete().eq('purpose', purpose).eq('target', target));
    },
    checkCode: (purpose, target, hash) => rpc('check_code', { p_purpose: purpose, p_target: target, p_code_hash: hash }),
    async findAccount(email) {
      const a = await rpc<{ user_id: string; has_profile: boolean; is_staff: boolean } | null>('server_find_account', { p_email: email });
      return a ? { userId: a.user_id, hasProfile: a.has_profile, isStaff: a.is_staff } : null;
    },
    async createUser(email, password) {
      const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
      if (!error) return { id: data.user.id };
      if (error.code === 'email_exists' || error.code === 'user_already_exists') return { error: 'exists' };
      if (error.code === 'weak_password') return { error: 'weak' };
      throw new Error(`createUser: ${error.message}`);
    },
    async deleteUser(userId) {
      const { error } = await db.auth.admin.deleteUser(userId);
      if (error) throw new Error(`deleteUser: ${error.message}`);
    },
    async setPassword(userId, password) {
      const { error } = await db.auth.admin.updateUserById(userId, { password });
      if (error) throw new Error(`setPassword: ${error.message}`);
    },
    revokeSessions: async (userId) => { await rpc('server_revoke_sessions', { p_user_id: userId }); },
    completeRegistrySignup: async (userId, gr) => { await rpc('complete_registry_signup', { p_user_id: userId, p_gr: gr }); },
    createGuestProfile: async (userId, g) => {
      await rpc('create_guest_profile', {
        p_user_id: userId, p_full_name: g.fullName, p_email: g.email, p_phone: g.phone, p_date_of_birth: g.dateOfBirth, p_gender: g.gender,
      });
    },
    createUnlistedProfile: async (userId, p) => {
      await rpc('create_unlisted_profile', {
        p_user_id: userId, p_gr: p.gr, p_kind: p.kind, p_full_name: p.fullName, p_email: p.email, p_phone: p.phone,
        p_date_of_birth: p.dateOfBirth, p_gender: p.gender, p_program_id: p.programId || null,
      });
    },
    submitVerification: async (v) => {
      await rpc('submit_verification_request', { p_gr: v.gr, p_full_name: v.fullName, p_email: v.email, p_phone: v.phone, p_message: v.message });
    },
    async branding() {
      const rows = check('settings', await db.from('site_settings').select('key, value').in('key', ['brand_name', 'support_email']))!;
      const get = (key: string, fallback: string) => {
        const v = rows.find((r) => r.key === key)?.value;
        return typeof v === 'string' && v.trim() ? v.trim() : fallback;
      };
      return { brand: get('brand_name', 'EventHive'), support: get('support_email', 'support@eventhive-su.in'), siteUrl: SITE };
    },
    async send(mail) {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': brevoKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { email: SENDER, name: mail.fromName }, to: [{ email: mail.to }], replyTo: { email: mail.replyTo },
          subject: mail.subject, htmlContent: mail.html, textContent: mail.text,
        }),
      });
      if (!res.ok) throw new Error(`Brevo ${res.status}: ${(await res.text()).slice(0, 300)}`);
    },
    background(work) {
      const safe = work.catch((e) => console.error('background task failed', e instanceof Error ? e.message : e));
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(safe);
    },
  };
}

let depsPromise: Promise<Deps> | null = null;
const getDeps = () => (depsPromise ??= makeDeps().catch((e) => { depsPromise = null; throw e; }));

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') ?? '';
  const headers = {
    ...corsHeaders,
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.some((r) => r.test(origin)) ? origin : SITE,
    Vary: 'Origin',
    'Content-Type': 'application/json',
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply({ ok: false, code: 'invalid', message: 'Use POST.' }, 405);

  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > 10_000) return reply({ ok: false, code: 'invalid', message: 'Request is too large.' }, 413);
    body = JSON.parse(text);
  } catch {
    return reply({ ok: false, code: 'invalid', message: 'Bad request.' }, 400);
  }

  try {
    const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    const result = await handle(await getDeps(), body, ip);
    return reply(result.body, result.status);
  } catch (e) {
    console.error('account function error', e instanceof Error ? e.message : e);
    return reply({ ok: false, code: 'server', message: 'Something went wrong. Please try again.' }, 500);
  }
});
