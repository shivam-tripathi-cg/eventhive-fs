import { useQuery } from '@tanstack/react-query';
import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { useAuth } from './auth';

export type ListRow = { id: string; name: string; sort: number; is_active: boolean };

async function fetchList(table: 'programs' | 'departments'): Promise<ListRow[]> {
  const { data, error } = await supabase.from(table).select('id, name, sort, is_active').order('sort').order('name');
  if (error) throw error;
  return data;
}

export const usePrograms = () => useQuery({ queryKey: ['list', 'programs'], queryFn: () => fetchList('programs') });
export const useDepartments = () => useQuery({ queryKey: ['list', 'departments'], queryFn: () => fetchList('departments') });

/** Hides screens the person has no permission for. The database enforces this again on every request. */
export function useHasPermission(permission: string): boolean {
  const { state } = useAuth();
  return state.status === 'ready' && state.access.permissions.includes(permission);
}

/** Turns database errors into plain sentences. */
export function friendlyError(error: PostgrestError | Error | null | undefined): string {
  if (!error) return 'Something went wrong.';
  const code = 'code' in error ? error.code : undefined;
  const message = error.message ?? '';
  if (code === '23505') return 'This already exists (the GR number or name is already used).';
  if (code === '23514') return 'Some details are not valid. Check the GR number, email and dates.';
  if (code === '23503') return 'This is still in use, so it cannot be removed.';
  if (code === '42501') return 'Not allowed. You need the permission for this and 2-step login.';
  if (message.includes('GR number cannot be changed')) return 'The GR number cannot be changed after the person has signed up.';
  if (message.includes('Date of birth is not valid')) return 'Date of birth is not valid.';
  return message || 'Something went wrong.';
}
