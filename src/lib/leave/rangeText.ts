import type { LeaveBooking } from '../schemas/records';

/** Dates covered by a booking, "14 Jul" or "14 – 18 Jul 2026" style. */
export function leaveRangeText(b: Pick<LeaveBooking, 'start_date' | 'end_date'>): string {
  const fmt = (d: string, withYear: boolean) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IE', {
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
  if (b.start_date === b.end_date) return fmt(b.start_date, true);
  return `${fmt(b.start_date, b.start_date.slice(0, 4) !== b.end_date.slice(0, 4))} – ${fmt(b.end_date, true)}`;
}
