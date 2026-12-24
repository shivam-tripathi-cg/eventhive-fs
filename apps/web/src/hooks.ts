import { useNavigate } from '@tanstack/react-router';
import { supabase } from './supabase';

/** After an account is created: log in with the new password and open the profile. */
export function useSignInThenProfile() {
  const navigate = useNavigate();
  return async (loginEmail: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: loginEmail, password });
    await navigate({ to: error ? '/login' : '/profile' });
  };
}
