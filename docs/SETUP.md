# EventHive setup guide

Domain: **eventhive-su.in** (GoDaddy). User site `eventhive-su.in`, admin site `admin.eventhive-su.in`.
Cloudflare nameservers for this domain: **bingo.ns.cloudflare.com** and **nero.ns.cloudflare.com**.
Dev database: https://oymmeckqzrjxphgjqvwg.supabase.co (Mumbai). Never put secret keys in this repo or in chat.

## 1. Point the domain at Cloudflare (GoDaddy)
1. GoDaddy > My Products > eventhive-su.in > DNS > Nameservers > Change Nameservers.
2. Choose "I'll use my own nameservers" and enter the two Cloudflare nameservers above. Save.
3. If DNSSEC is switched on at GoDaddy, switch it off first.
4. Wait (minutes to a few hours). Cloudflare emails you when the domain is Active.

## 2. Cloudflare basics (after Active)
1. SSL/TLS > Edge Certificates > turn on "Always Use HTTPS".
2. Email > Email Routing > enable, create `support@eventhive-su.in` forwarding to your Gmail, confirm the verification email.
   (Cloudflare adds the MX and SPF records for you.)

## 3. Brevo (sending email from your own domain)
1. Brevo > top-right menu > Senders, Domains & Dedicated IPs > Domains > Add a domain > `eventhive-su.in`.
2. Brevo shows DNS records (a Brevo code TXT, two DKIM CNAMEs, a DMARC TXT). Add each one in Cloudflare > DNS.
   Set every CNAME to **DNS only** (grey cloud). Only one SPF record may exist: if you need both Cloudflare and Brevo, use
   `v=spf1 include:_spf.mx.cloudflare.net include:spf.brevo.com ~all`.
3. Back in Brevo click Authenticate. Then add a sender `EventHive <noreply@eventhive-su.in>`.
4. Brevo > SMTP & API: create an SMTP key (for Supabase login emails) and an API key (for pass emails).
   Keep both private. They go only into Supabase settings or Supabase secrets, never into the repo.

## 4. Supabase dev project (dashboard)
1. Authentication > Sign In / Providers: turn **off** "Allow new users to sign up" (accounts are created by our own functions).
2. Authentication > URL Configuration: Site URL `http://localhost:5173`; add redirect URLs
   `http://localhost:5173/**`, `http://localhost:5174/**`, `https://*.workers.dev/**`. (Production URLs are added on the prod project.)
3. Authentication > Multi-Factor: make sure TOTP (authenticator app) is enabled.
4. Authentication > SMTP Settings (after step 3 is done): host `smtp-relay.brevo.com`, port `587`, your Brevo SMTP login and key,
   sender `noreply@eventhive-su.in`.
5. Project Settings > API Keys: copy the **Publishable** key (safe for the browser). Never use the secret/service_role key in the apps.

## 5. First super admin (dev)
1. Authentication > Users > Add user > Create new user (email + strong password, tick auto-confirm).
2. Give Claude the email (not the password). It will run the SQL that makes this user the single super admin
   (or run `docs/RUNBOOK.md` step 2 yourself).
3. Sign in on the admin site. It asks you to set up 2-step login. Add a second device on the Security page.

## 6. Deploy the two sites on Cloudflare
For each site: Workers & Pages > Create > Import a repository > pick `eventhive-fs` (authorise the Cloudflare GitHub app).

| Setting | Admin site | User site |
|---|---|---|
| Project/Worker name | `eventhive-admin` | `eventhive-web` |
| Root directory | `/` (repo root) | `/` |
| Build command | `npm ci && npm run build -w @eventhive/admin` | `npm ci && npm run build -w @eventhive/web` |
| Deploy command | `npx wrangler deploy --config apps/admin/wrangler.jsonc` | `npx wrangler deploy --config apps/web/wrangler.jsonc` |
| Build variables | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | same two |

The Worker name must match the `name` inside each `wrangler.jsonc`.
After the first deploy, open Settings > Domains & Routes > Add > Custom domain:
`admin.eventhive-su.in` for the admin site; `eventhive-su.in` and `www.eventhive-su.in` for the user site.

## 7. GitHub repository secrets (keep-alive job)
Repo > Settings > Secrets and variables > Actions: `DEV_SUPABASE_URL`, `DEV_SUPABASE_ANON_KEY`
(and `PROD_SUPABASE_URL`, `PROD_SUPABASE_ANON_KEY` once prod exists). They keep free projects from pausing.

## Run on your own computer (optional)
```
npm install
cp .env.example .env     # fill in the two values
npm run dev:admin        # http://localhost:5174
npm run dev:web          # http://localhost:5173
npm test
```

## 8. Sign-up function settings (Phase 2b)
Do these once on the dev project, and again on prod when it is approved.
1. Supabase > Edge Functions > Secrets: `BREVO_API_KEY` (the Brevo **API** key), `TURNSTILE_SECRET_KEY`, `OTP_PEPPER` (a long random text, made once and never changed:
   changing it invalidates codes that are in flight). Never paste these in chat or the repo. The function also reads `SUPABASE_URL` and the secret key, which Supabase sets by itself.
2. Brevo > Security > **Authorised IPs**: make sure blocking of unknown IP addresses is **off** for API keys. Supabase functions do not have a fixed address,
   so with blocking on, every email fails with "unrecognised IP address".
3. Supabase > Authentication > Sign In / Providers > Email: set **Minimum password length** to 10, so even the "change password" button cannot be used to set a short password.
4. Supabase > Authentication > Rate Limits: the password login limit is per address, and a whole campus shares one address. Raise "Rate limit for sign-ups and sign-ins"
   (and token refreshes) before a big event. Test it in the Phase 6 load test.
5. Cloudflare > Workers > eventhive-web > Settings > Variables and Secrets (build): `VITE_TURNSTILE_SITE_KEY` = the Turnstile **site** key (public). Redeploy after adding it.
   The Turnstile widget lists only the live domains, so the sign-up pages will not show the check on `localhost`.
6. Deploy the function from the Claude chat (it asks for approval), or with the Supabase CLI: `supabase functions deploy account --no-verify-jwt`.
