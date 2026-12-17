import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { parseAdminAccess, type AdminAccess } from '@eventhive/shared';
import { supabase } from './supabase';

/**
 * Where the signed-in person is in the login process.
 * The database makes the final decision on every request; this only decides which screen to show.
 */
export type AuthState =
  | { status: 'loading' }
  | { status: 'signed_out' }
  | { status: 'not_staff'; email: string }
  | { status: 'needs_mfa_enroll'; email: string; access: AdminAccess }
  | { status: 'needs_mfa_verify'; email: string; access: AdminAccess }
  | { status: 'ready'; email: string; access: AdminAccess };

interface AuthContextValue {
  state: AuthState;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function computeState(): Promise<AuthState> {
  const { data: sessionData } = await supabase.auth.getSession();
  const session = sessionData.session;
  if (!session) return { status: 'signed_out' };
  const email = session.user.email ?? '';

  // Staff check first (works before 2-step), so ordinary users are never asked to set up 2-step here.
  const { data: json, error } = await supabase.rpc('my_admin_access');
  if (error) return { status: 'not_staff', email };
  const access = parseAdminAccess(json);
  if (!access.isStaff || !access.isActive) return { status: 'not_staff', email };

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel === 'aal2') return { status: 'ready', email, access };
  if (aal?.nextLevel === 'aal2') return { status: 'needs_mfa_verify', email, access };
  return { status: 'needs_mfa_enroll', email, access };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  const refresh = useCallback(async () => {
    try {
      setState(await computeState());
    } catch {
      setState({ status: 'signed_out' });
    }
  }, []);

  useEffect(() => {
    void refresh();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setState({ status: 'signed_out' });
      else if (event === 'SIGNED_IN' || event === 'MFA_CHALLENGE_VERIFIED' || event === 'USER_UPDATED') {
        // Defer: supabase-js must not be called inside its own auth callback.
        setTimeout(() => void refresh(), 0);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [refresh]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setState({ status: 'signed_out' });
  }, []);

  const value = useMemo(() => ({ state, refresh, signOut }), [state, refresh, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
