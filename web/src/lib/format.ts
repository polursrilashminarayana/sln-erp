// Small pure helpers (tested in format.test.ts)

/** Bill number exactly as the database makes it: prefix + zero-padded number. */
export function formatDocNumber(prefix: string, n: number, pad = 4): string {
  return prefix + String(n).padStart(pad, '0');
}

/** Financial year label for a date (April–March), e.g. 2026-12-18 -> "26-27". */
export function fyLabel(d: Date): string {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(y % 100).padStart(2, '0')}-${String((y + 1) % 100).padStart(2, '0')}`;
}

/** Indian date format DD-MM-YYYY from an ISO date or timestamp string. */
export function inDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

/** Indian date + time in shop time zone. */
export function inDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

/** Rupees from paise, Indian grouping: 123456789 -> "₹12,34,567.89". */
export function rupees(paise: number): string {
  return '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Basic GSTIN shape check (15 chars, state code + PAN + entity + Z + checksum char). */
export function looksLikeGstin(v: string): boolean {
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v.trim().toUpperCase());
}
