import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from './ui';

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error('Could not load the security check')); };
    document.head.appendChild(s);
  });
  return loading;
}

function Widget({ onToken }: { onToken: (token: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let id: string | undefined;
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !box.current || !window.turnstile) return;
        id = window.turnstile.render(box.current, {
          sitekey: SITE_KEY,
          callback: (t: string) => onToken(t),
          'expired-callback': () => onToken(null),
          'error-callback': () => onToken(null),
        });
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      if (id) window.turnstile?.remove(id);
    };
  }, [onToken]);

  if (failed) return <Alert kind="error">The security check could not load. Turn off ad blockers or check your internet, then refresh.</Alert>;
  return <div ref={box} className="min-h-[65px] flex justify-center" data-testid="turnstile" />;
}

/**
 * Cloudflare Turnstile. A token works once, so call renew() after every request that used it.
 * `token` is null until the check has passed.
 */
export function useCaptcha() {
  const [token, setToken] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const renew = useCallback(() => { setToken(null); setRound((r) => r + 1); }, []);
  const widget = SITE_KEY
    ? <Widget key={round} onToken={setToken} />
    : <Alert kind="error">The security check is not set up on this site yet.</Alert>;
  return { token, widget, renew };
}
