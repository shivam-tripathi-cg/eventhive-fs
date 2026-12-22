# Roadmap (summary - full detail is kept in the Claude Project notes)

| Phase | What | Status |
|---|---|---|
| 0 | Accounts, domain, email, hosting | Done |
| 1 | Admin roles, site settings, audit, admin and user skeleton, deploy | Done |
| 2a | Programs/departments, student/faculty registry, profiles, admin screens | Done |
| 2b | Sign up, login (GR + password), password reset, guest sign up, profile, user management | Built on dev; needs real email test, then prod approval |
| 3 | Events, media, featured event, public Home/Explore/details | Planned |
| 4 | Registration engine: forms, teams, capacity, waiting list, cancellation, modules | Planned |
| 5 | Manual payment (own QR + UTR), real QR passes, pass email, verify function | Planned |
| 6 | Notifications, reminders, backups, security review, load test, production launch | Planned |
| Later | Gate staff (volunteers) and QR scanning | Later |

Workflow: migrations are numbered SQL files, applied to dev first and to prod only after approval; every change ships as a zip of changed files.
