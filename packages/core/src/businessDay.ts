/**
 * Which business day an entry belongs to (lesson from our earlier POS 2). A bar that
 * opens on Tuesday and closes at 2 a.m. books the 1 a.m. sales to Tuesday.
 *
 * Rule: if a day is open, everything belongs to that day, whatever the clock
 * says. With no open day, the business day is the local calendar date, minus
 * one day for times before the branch's cut-off hour.
 */
export interface BusinessDayOptions {
  timeZone: string;      // e.g. "Africa/Kampala"
  cutoffHour: number;    // 0-12; entries before this local hour belong to the previous day
  openDayDate?: string;  // YYYY-MM-DD of the day currently open, if any
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function localParts(at: Date, timeZone: string): { date: string; hour: number } {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

export function addDays(date: string, days: number): string {
  if (!DATE_RE.test(date)) throw new Error(`Not a date: ${date}`);
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function businessDay(at: Date, opts: BusinessDayOptions): string {
  if (opts.openDayDate) {
    if (!DATE_RE.test(opts.openDayDate)) throw new Error(`Not a date: ${opts.openDayDate}`);
    return opts.openDayDate;
  }
  if (opts.cutoffHour < 0 || opts.cutoffHour > 12) throw new Error('cutoffHour must be between 0 and 12');
  const { date, hour } = localParts(at, opts.timeZone);
  return hour < opts.cutoffHour ? addDays(date, -1) : date;
}
