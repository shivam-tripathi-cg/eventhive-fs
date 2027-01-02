const IST = 'Asia/Kolkata';

/** All dates are stored as UTC timestamps and shown in Indian Standard Time. */
export function formatIST(input: string | number | Date, options?: Intl.DateTimeFormatOptions): string {
  const d = input instanceof Date ? input : new Date(input);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    ...options,
  }).format(d);
}

/** A stored time as the value of a datetime box showing IST, whatever the computer's time zone is. */
export const toIstInput = (iso: string) => new Date(Date.parse(iso) + 19_800_000).toISOString().slice(0, 16);
/** The value of a datetime box (IST) as a timestamp the database understands. */
export const fromIstInput = (value: string) => `${value}:00+05:30`;
