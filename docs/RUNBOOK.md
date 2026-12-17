# Runbook

## Create the first (and only) super admin
1. In the Supabase dashboard: Authentication > Users > Add user (email + strong password, auto-confirm).
2. Copy the new user's id and run in the SQL editor (as the project owner):
   `insert into public.admin_staff (user_id, role, display_name) values ('<USER ID>', 'super_admin', 'Shivam');`
3. Sign in on the admin site and enroll an authenticator app. Enroll a second device as well.

## Lost authenticator (super admin locked out)
Only the project owner can do this, from the Supabase SQL editor:
`delete from auth.mfa_factors where user_id = '<USER ID>';`
Then sign in and enroll again. Do this only if you cannot use either enrolled device.

## Move the super admin role
Sign in as super admin (with 2-step) and call `select public.transfer_super_admin('<NEW ADMIN USER ID>');`
The new person must already be an active admin.

## Guard against mistakes
The super admin row cannot be deleted, disabled or demoted by anyone except `transfer_super_admin`.
