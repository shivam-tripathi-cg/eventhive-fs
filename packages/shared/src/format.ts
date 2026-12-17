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
