# Phase 2 design notes

## Who can sign up
- **Students and faculty** are added by admin in *Students* (GR number, name, date of birth, gender, program, department, email).
  They are data, not accounts. Signing up claims a row. One GR number = one account (database enforced).
- **Guests** enter their own details (name, email, phone, date of birth, gender) and verify their email. No college/organization.
- Profiles are read-only for the user. Students/faculty details always come from the registry; a change in the registry
  updates the profile. Guests can ask for a correction (`profile_correction_requests`); admin edits guest profiles.

## Login
- Students and faculty log in with **GR number + password**. The login system needs an email-shaped name, so each GR maps to an
  internal address `gr@students.eventhive-su.in` that never receives mail (`grLoginEmail` in `packages/shared/src/gr.ts`), for example `123456@students.eventhive-su.in`.
  The real registry email is only used for one-time codes and password reset.
- Because that internal address is derived from the GR number, a GR number can **never be changed after the person signs up**
  (a database trigger enforces this). Create a new row instead.
- Guests log in with their real email.

## Rules enforced in the database
- Only an admin with `students.manage` and 2-step login can read or change the registry.
- A student needs a program; faculty do not. A department is always required.
- GR numbers: exactly 6 digits (numbers only). Spaces are removed. Duplicates refused.
- Admins cannot set `claimed_by` (only the server can, at sign-up).
- Signed-in users only have the table rights they need. New tables are private until a migration grants access.

## Login summary
Sign up: GR number -> code emailed to the registry email -> choose password. Log in: GR number + password (no code each time).
Codes are used only for sign up and password reset.

## Phase 2b: how sign-up, reset and blocking work
One Edge Function, `account` (`supabase/functions/account`), handles seven actions: `signup-start`, `signup-finish`, `reset-start`,
`reset-finish`, `request-verification`, `guest-start`, `guest-finish`. It is one function on purpose: fewer cold starts, one deploy.
`verify_jwt` is **off** because visitors are not logged in yet; the function protects itself instead.

Every request must:
1. Pass **Turnstile** (a token works once; the website asks for a new one after every call).
2. Stay inside rate limits (`rate_limits` table): 100 requests per 10 minutes per address (generous, because a campus Wi-Fi shares one
   address), 5 code emails per person per hour, 20 code attempts per person per hour, 3 verification requests per GR per day,
   and 280 emails a day overall (Brevo free plan allows 300).

One-time codes: 6 digits, stored only as a keyed hash (HMAC with the `OTP_PEPPER` secret), valid 10 minutes, 5 wrong tries then locked,
one new code per 60 seconds, used once. They live in `signup_codes`, which browsers can never read.

Privacy: password reset and guest sign-up give the **same reply** whether or not the account exists, and send the email after replying.
Student sign-up does say when a GR number is not listed (that is needed to offer "ask to be added"); captcha and limits slow down guessing.

Blocking: `profiles.blocked_at` is the admin's block, `profiles.is_active` follows the registry. A database trigger bans the login
(`auth.users.banned_until`) and deletes the sessions when either one stops the person. Admins use the `set_account_blocked()` function
(needs `users.manage` + 2-step; never for staff or yourself). A guest's email and `is_active` cannot be edited directly.

Passwords: at least 10 characters, at most 72, not common, not containing the GR number or email name. The same rules file
(`supabase/functions/account/rules.ts`) is used by the website and the server; the server is the one that enforces them.
After a reset, every device is logged out.

## Browser checks
`tests/browser/phase2b.py` runs the real built sites in Chromium with a fake Supabase and fake Turnstile (no real emails, no real data).
See the top of that file for the commands. Run it before every release; it is not part of CI yet.
