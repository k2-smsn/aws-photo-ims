import type { Db } from "../../db/query.ts";
import { withTransaction } from "../../db/transaction.ts";
import { AppError } from "../../lib/app-error.ts";
import { writeAudit } from "../../lib/audit.ts";
import { changeBookingStatus } from "../../lib/booking-status.ts";
import { notifyUser } from "../../lib/notify.ts";
import { findService } from "../catalog/repo.ts";
import { createTransactionWithInvoice } from "../transactions/create-transaction.ts";
import { lockBooking, requireStatus } from "./access.ts";
import type { BookingRow } from "./repo.ts";
import { insertProposal, withdrawPendingProposals } from "./schedule-repo.ts";

// MANAGER BOOKING REVIEW
// Approval needs a known price. A catalog service with a FIXED price has one, so the booking goes straight to
// the deposit stage at its snapshot price. A STARTING_AT service or a custom request waits for a quotation.

export interface ScheduleInput {
  eventDate: string;
  startTime: string;
  endTime: string;
}

export async function approveBooking(userId: number, bookingId: number): Promise<void> {
  await withTransaction(async (connection) => {
    const booking = await lockBooking(connection, bookingId);
    requireStatus(booking, "PENDING_REVIEW");
    const fixedPrice = await fixedPriceOf(connection, booking);
    await moveApprovedBooking(connection, userId, booking, fixedPrice);
    await writeAudit(connection, {
      userId,
      entityName: "BOOKINGS",
      recordId: bookingId,
      actionType: "APPROVE",
      newValues: { fixedPrice },
    });
    await notifyUser(connection, booking.CustomerUserID, approvalNotice(bookingId, fixedPrice));
  });
}

export async function rejectBooking(userId: number, bookingId: number, reason: string): Promise<void> {
  await withTransaction(async (connection) => {
    const booking = await lockBooking(connection, bookingId);
    requireStatus(booking, "PENDING_REVIEW", "AWAITING_QUOTATION");
    await withdrawPendingProposals(connection, bookingId);
    await changeBookingStatus(connection, {
      bookingId,
      from: booking.BookingStatus,
      to: "REJECTED",
      userId,
      reason,
    });
    await writeAudit(connection, {
      userId,
      entityName: "BOOKINGS",
      recordId: bookingId,
      actionType: "REJECT",
      reason,
    });
    await notifyUser(connection, booking.CustomerUserID, {
      title: `Booking #${bookingId} was not accepted`,
      message: `Your booking #${bookingId} was not accepted. Reason: ${reason}`,
      type: "BOOKING_REJECTED",
    });
  });
}

export async function proposeSchedule(
  userId: number,
  bookingId: number,
  schedule: ScheduleInput,
): Promise<void> {
  await withTransaction(async (connection) => {
    const booking = await lockBooking(connection, bookingId);
    requireStatus(booking, "PENDING_REVIEW");
    assertScheduleChanges(booking, schedule);
    await insertProposal(connection, {
      bookingId,
      proposedByUserId: userId,
      previous: {
        eventDate: booking.EventDate,
        startTime: booking.PreferredStartTime,
        endTime: booking.PreferredEndTime,
      },
      proposed: schedule,
    });
    await changeBookingStatus(connection, {
      bookingId,
      from: "PENDING_REVIEW",
      to: "SCHEDULE_PROPOSED",
      userId,
      reason: `Proposed ${schedule.eventDate} ${schedule.startTime} to ${schedule.endTime}`,
    });
    await notifyUser(connection, booking.CustomerUserID, {
      title: `New schedule proposed for booking #${bookingId}`,
      message: `We proposed ${schedule.eventDate}, ${schedule.startTime.slice(0, 5)} to ${schedule.endTime.slice(0, 5)} for booking #${bookingId}. Please accept or reject it.`,
      type: "SCHEDULE_PROPOSED",
    });
  });
}

// Returns the snapshot price when the booked service is still priced FIXED, otherwise null.
async function fixedPriceOf(db: Db, booking: BookingRow): Promise<string | null> {
  if (booking.BookingType !== "CATALOG" || booking.ServiceID === null) return null;
  const service = await findService(db, booking.ServiceID);
  return service?.PricingType === "FIXED" ? booking.ServicePriceSnapshot : null;
}

async function moveApprovedBooking(
  db: Db,
  userId: number,
  booking: BookingRow,
  fixedPrice: string | null,
): Promise<void> {
  if (fixedPrice !== null) {
    await createTransactionWithInvoice(db, booking.BookingID, "PENDING_REVIEW", fixedPrice, userId);
    return;
  }
  await changeBookingStatus(db, {
    bookingId: booking.BookingID,
    from: "PENDING_REVIEW",
    to: "AWAITING_QUOTATION",
    userId,
    reason: "Approved; a quotation is being prepared",
  });
}

function approvalNotice(bookingId: number, fixedPrice: string | null) {
  return {
    title: `Booking #${bookingId} approved`,
    message:
      fixedPrice !== null
        ? `Your booking #${bookingId} is approved. Please pay the deposit to confirm it.`
        : `Your booking #${bookingId} is approved. We are preparing a quotation for you.`,
    type: "BOOKING_APPROVED",
  };
}

function assertScheduleChanges(booking: BookingRow, schedule: ScheduleInput): void {
  const same =
    booking.EventDate === schedule.eventDate &&
    booking.PreferredStartTime === schedule.startTime &&
    booking.PreferredEndTime === schedule.endTime;
  if (same) throw new AppError(400, "SAME_SCHEDULE", "The proposed schedule is the same as the current one");
  if (schedule.endTime <= schedule.startTime) {
    throw new AppError(400, "VALIDATION_ERROR", "The end time must be after the start time");
  }
}
