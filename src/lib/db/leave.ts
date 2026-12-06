import { countLeaveDays } from '../leave/engine';
import type { LeaveProposal } from '../leave/parse';
import type { Capture, LeaveBooking } from '../schemas/records';
import type { WorkSettings } from '../work/settings';
import type { AirheadDb } from './db';
import { baseRecord, save, softDelete, update } from './repository';

export { leaveRangeText } from '../leave/rangeText';

export type LeaveFields = Pick<
  LeaveBooking,
  'start_date' | 'end_date' | 'start_half' | 'end_half' | 'leave_type' | 'status' | 'share_us'
> &
  Partial<Pick<LeaveBooking, 'note' | 'capture_id'>>;

/**
 * Creates or updates a leave booking (Task 4.6). The working days it costs are
 * worked out on the device and cached on the row for the server's SQL jobs.
 */
export async function saveLeave(
  db: AirheadDb,
  userId: string,
  fields: LeaveFields,
  work: WorkSettings,
  existing?: LeaveBooking,
): Promise<LeaveBooking> {
  const end = fields.end_date < fields.start_date ? fields.start_date : fields.end_date;
  const row: LeaveBooking = {
    ...(existing ?? { ...baseRecord(userId), note: null, capture_id: null }),
    ...fields,
    end_date: end,
    // A one-day booking can't be half at both ends.
    end_half: fields.start_date === end && fields.start_half ? false : fields.end_half,
    days: countLeaveDays({ ...fields, end_date: end }, work),
  };
  return save(db, 'leave_bookings', row);
}

export const deleteLeave = (db: AirheadDb, id: string) => softDelete(db, 'leave_bookings', id);

/**
 * Books the leave a capture like "AL 14–18 July" proposed, as planned leave,
 * and marks the capture so the card goes (Today and Suggestions share this).
 */
export async function bookLeaveProposal(
  db: AirheadDb,
  userId: string,
  capture: Capture,
  work: WorkSettings,
): Promise<LeaveBooking> {
  const p = capture.payload.leave_proposal as LeaveProposal;
  const b = await saveLeave(
    db,
    userId,
    { ...p, status: 'planned', share_us: false, capture_id: capture.id },
    work,
  );
  await update(db, 'captures', capture.id, {
    payload: { ...capture.payload, leave_booking_id: b.id },
  });
  return b;
}

/** Dismisses a proposed booking: the capture keeps it, marked dismissed. */
export const dismissLeaveProposal = (db: AirheadDb, capture: Capture) =>
  update(db, 'captures', capture.id, { payload: { ...capture.payload, leave_dismissed: true } });
