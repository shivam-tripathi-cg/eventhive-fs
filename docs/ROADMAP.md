# Roadmap (summary - full detail is kept in the Claude Project notes)

| Phase | What | Status |
|---|---|---|
| 0 | Accounts, domain, email, hosting | Done |
| 1 | Admin roles, site settings, audit, admin and user skeleton, deploy | Done |
| 2a | Programs, student/faculty registry, profiles, admin screens | Done |
| 2b | Sign up, login (GR + password), password reset, guest sign up, profile, user management | Done on dev; prod needs approval |
| 3 | Events, media, featured event, public Home/Explore/details | Built on dev; browser check and design polish pending |
| 4a | Registration database: who may register, teams, capacity, waiting list, form answers, holds, cancellation | Built on dev |
| 4b | Admin: registration settings, pass levels, form builder | Built on dev |
| 4c | Website: Register button, form, "Registered" page, cancel | Planned |
| 4d | Admin: registrations list and insights | Planned |
| 4e | Media contributions and volunteer applications | Planned |
| 5 | Manual payment (own QR + UTR), real QR passes, pass email, verify function | Planned |
| 6 | Notifications, reminders, backups, security review, load test, production launch | Planned |
| Later | Gate staff (volunteers) and QR scanning | Later |

Workflow: migrations are numbered SQL files, applied to dev first and to prod only after approval; every change ships as a zip of changed files.
