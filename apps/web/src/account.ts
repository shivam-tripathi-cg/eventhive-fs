import { supabase } from './supabase';

export type AccountReply =
  | { ok: true; status?: 'account' | 'signup' | 'unknown'; email?: string; wait?: number }
  | { ok: false; code: string; message: string };

/** Calls the `account` Edge Function. Every call needs a fresh security-check token. */
export async function callAccount(action: string, payload: Record<string, unknown>, captcha: string): Promise<AccountReply> {
  const { data, error } = await supabase.functions.invoke('account', { body: { action, captcha, ...payload } });
  if (!error) return data as AccountReply;
  // For answers like 429 the body still holds our plain-language message.
  const context = (error as { context?: Response }).context;
  if (context && typeof context.json === 'function') {
    try {
      const body = (await context.json()) as AccountReply;
      if (body && typeof body === 'object' && 'ok' in body) return body;
    } catch {
      /* fall through */
    }
  }
  return { ok: false, code: 'network', message: 'Could not reach the server. Check your internet and try again.' };
}
