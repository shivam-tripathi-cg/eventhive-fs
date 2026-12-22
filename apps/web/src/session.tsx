import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export interface Profile {
  user_id: string;
  account_type: 'student' | 'faculty' | 'guest';
  gr_number: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  gender: 'male' | 'female' | 'other' | null;
  program_name: string | null;
  department_name: string | null;
  is_active: boolean;
  blocked_at: string | null;
}

interface SessionValue {
  /** 'loading' until the browser has checked for a saved login. */
  status: 'loading' | 'out' | 'in';
  userId: string | null;
  /** The email this login uses (for students it is the internal GR address). */
  authEmail: string | null;
  /** null while loading, or when this login has no user profile (for example an admin account). */
  profile: Profile | null;
  profileLoading: boolean;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

const PROFILE_COLUMNS =
  'user_id, account_type, gr_number, full_name, email, phone, date_of_birth, gender, program_name, department_name, is_active, blocked_at';

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;
  const profileQuery = useQuery({
    enabled: userId !== null,
    queryKey: ['profile', userId],
    queryFn: async (): Promise<Profile | null> => {
      const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('user_id', userId!).maybeSingle();
      if (error) throw error;
      return data as Profile | null;
    },
  });

  const value = useMemo<SessionValue>(
    () => ({
      status: session === undefined ? 'loading' : session ? 'in' : 'out',
      userId,
      authEmail: session?.user.email ?? null,
      profile: profileQuery.data ?? null,
      profileLoading: userId !== null && profileQuery.isLoading,
      signOut: async () => {
        await supabase.auth.signOut();
        qc.removeQueries({ queryKey: ['profile'] });
      },
    }),
    [session, userId, profileQuery.data, profileQuery.isLoading, qc],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
