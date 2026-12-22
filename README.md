# EventHive

Campus event platform for Swaminarayan University.

- `apps/web` - user site (eventhive.in)
- `apps/admin` - admin site (admin.eventhive.in)
- `packages/shared` - shared UI and types
- `supabase/migrations` - every database change, numbered, applied to dev first and to prod only after approval
- `supabase/tests` - SQL tests for security rules (run on dev only)
- `supabase/functions` - Edge Functions (`account`: sign-up, reset, verification requests)
- `tests/browser` - browser checks with a fake backend (see the top of the file)
- `docs` - decisions and runbooks

Rules: the database is the source of truth, every table has RLS, no secrets in this repo, free-plan limits respected.

## Quick start
See `docs/SETUP.md` for the full step-by-step guide (domain, email, Supabase, Cloudflare).

```
npm install
cp .env.example .env
npm run dev:admin
```

Checks run on every push: typecheck, unit tests, build.
