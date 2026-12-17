# EventHive

Campus event platform for Swaminarayan University.

- `apps/web` - user site (eventhive.in)
- `apps/admin` - admin site (admin.eventhive.in)
- `packages/shared` - shared UI and types
- `supabase/migrations` - every database change, numbered, applied to dev first and to prod only after approval
- `supabase/tests` - SQL tests for security rules (run on dev only)
- `docs` - decisions and runbooks

Rules: the database is the source of truth, every table has RLS, no secrets in this repo, free-plan limits respected.
