// Supabase returns at most 1000 rows per request, so totals must read every page.
export async function fetchAll<T = any>(build: (from: number, to: number) => PromiseLike<{ data: any; error: any }>, max = 20000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export const sumBy = (rows: any[], key = 'amount') => rows.reduce((t, r) => t + Number(r[key] || 0), 0);

// Last n month keys ("2026-11") ending with the month of ymd, oldest first.
export function lastMonths(ymd: string, n: number): string[] {
  let y = Number(ymd.slice(0, 4));
  let m = Number(ymd.slice(5, 7));
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
  }
  return out;
}
export const monthLabel = (k: string) =>
  new Date(`${k}-01T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', year: '2-digit', timeZone: 'UTC' });

// CSV that opens correctly in Excel (BOM + quoting). Cells starting with = + - @ are neutralised.
export function toCsv(headers: string[], rows: (string | number | null)[][]): string {
  const cell = (v: any) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
