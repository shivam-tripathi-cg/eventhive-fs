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

## Still to build (Phase 2b)
Edge Functions for sign-up (GR check, one-time code by email, create account), password reset, "request verification",
guest sign-up, and the user-site sign-up / login / profile pages.
