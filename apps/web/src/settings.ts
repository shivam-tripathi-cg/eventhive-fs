import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

export interface PublicSettings {
  brand_name: string;
  university_name: string;
  tagline: string;
  logo_url: string | null;
  support_email: string | null;
  steps: string[];
  helpline: string | null;
}

const str = (v: unknown, fallback: string): string => (typeof v === 'string' && v.trim() ? v : fallback);
const optStr = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** Everything the visitor sees about the site itself comes from the database (public settings only). */
export function usePublicSettings() {
  return useQuery({
    queryKey: ['public_settings'],
    queryFn: async (): Promise<PublicSettings> => {
      const { data, error } = await supabase.from('site_settings').select('key, value').eq('is_public', true);
      if (error) throw error;
      const m = new Map((data ?? []).map((r) => [r.key, r.value]));
      return {
        brand_name: str(m.get('brand_name'), 'EventHive'),
        university_name: str(m.get('university_name'), ''),
        tagline: str(m.get('tagline'), ''),
        logo_url: optStr(m.get('logo_url')),
        support_email: optStr(m.get('support_email')),
        helpline: optStr(m.get('helpline')),
        steps: ['home_step_1', 'home_step_2', 'home_step_3'].map((k) => str(m.get(k), '')).filter(Boolean),
      };
    },
  });
}

export interface ProgramOption { id: string; name: string }

/** The list of programs a person can pick from. Admins manage it; visitors can read the active ones. */
export function usePrograms() {
  return useQuery({
    queryKey: ['programs'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ProgramOption[]> => {
      const { data, error } = await supabase.from('programs').select('id, name').order('sort').order('name');
      if (error) throw error;
      return data ?? [];
    },
  });
}
