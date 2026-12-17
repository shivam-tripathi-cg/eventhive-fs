import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';

export function OverviewPage() {
  const { state } = useAuth();
  const catalog = useQuery({
    queryKey: ['admin_permissions'],
    queryFn: async () => {
      const { data, error } = await supabase.from('admin_permissions').select('key, description, sort').order('sort');
      if (error) throw error;
      return data;
    },
  });
  if (state.status !== 'ready') return null;
  const { access } = state;
  const descriptions = new Map((catalog.data ?? []).map((p) => [p.key, p.description]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl font-bold">Overview</h1>
        <p className="text-sm text-neutral-500 mt-1">Signed in with 2-step verification.</p>
      </div>

      <div className="bg-white border border-line rounded-2xl p-5 shadow-sm">
        <h2 className="font-serif text-lg font-bold">Your access</h2>
        <p className="text-sm mt-1">
          Role: <b className="capitalize">{access.role?.replace('_', ' ')}</b>
        </p>
        <ul className="mt-3 grid sm:grid-cols-2 gap-2">
          {access.permissions.map((p) => (
            <li key={p} className="flex items-start gap-2 text-sm rounded-xl border border-line bg-paper px-3 py-2">
              <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" />
              <span>
                <span className="font-semibold">{p}</span>
                <span className="block text-xs text-neutral-500">{descriptions.get(p)}</span>
              </span>
            </li>
          ))}
          {access.permissions.length === 0 && <li className="text-sm text-neutral-500">No permissions assigned yet.</li>}
        </ul>
      </div>
    </div>
  );
}
