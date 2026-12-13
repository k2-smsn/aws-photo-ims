import { getPool } from "../db/pool.ts";
import { execute, queryOne, queryRows, type Db } from "../db/query.ts";
import { withTransaction } from "../db/transaction.ts";
import { changeBookingStatus } from "../lib/booking-status.ts";
import { notifyPermissionHolders, notifyUser } from "../lib/notify.ts";
import { getNumberSetting } from "../lib/settings.ts";

// EXPIRED QUOTATIONS AND SCHEDULE PROPOSALS
// An offer the customer did not answer in time becomes EXPIRED and the booking goes back to the manager: an
// expired quotation returns it to AWAITING_QUOTATION for a new version, and an expired schedule proposal returns
// it to PENDING_REVIEW, the same as when the customer rejects.

export async function expireOffers(): Promise<number> {
  const quotations = await expireQuotations();
  const proposals = await expireProposals();
  return quotations + proposals;
}

async function expireQuotations(): Promise<number> {
  const rows = await queryRows<Offer>(
    getPool(),
    "SELECT QuotationID AS OfferID, BookingID FROM QUOTATIONS WHERE QuotationStatus = 'SENT' AND ValidUntil <= NOW() LIMIT 200",
  );
  return countTrue(rows, (offer) => withTransaction((connection) => expireQuotation(connection, offer)));
}

async function expireProposals(): Promise<number> {
  const hours = await getNumberSetting(getPool(), "SCHEDULE_PROPOSAL_EXPIRY_HOURS");
  const rows = await queryRows<Offer>(
    getPool(),
    `SELECT ScheduleHistoryID AS OfferID, BookingID FROM BOOKING_SCHEDULE_HISTORY
     WHERE ProposalStatus = 'PENDING' AND CreatedAt + INTERVAL ? HOUR <= NOW() LIMIT 200`,
    [hours],
  );
  return countTrue(rows, (offer) =>
    withTransaction((connection) => expireProposal(connection, offer, hours)),
  );
}

interface Offer {
  OfferID: number;
  BookingID: number;
}

async function countTrue(offers: Offer[], expire: (offer: Offer) => Promise<boolean>): Promise<number> {
  let count = 0;
  for (const offer of offers) if (await expire(offer)) count += 1;
  return count;
}

// The booking is locked first, as the customer's answer does, then the offer is checked again.
async function expireQuotation(db: Db, offer: Offer): Promise<boolean> {
  const customerUserId = await lockBookingIn(db, offer.BookingID, "QUOTATION_SENT");
  const result = await execute(
    db,
    "UPDATE QUOTATIONS SET QuotationStatus = 'EXPIRED' WHERE QuotationID = ? AND QuotationStatus = 'SENT' AND ValidUntil <= NOW()",
    [offer.OfferID],
  );
  if (customerUserId === null || result.affectedRows !== 1) return false;
  const reason = "The quotation expired without an answer";
  await changeBookingStatus(db, {
    bookingId: offer.BookingID,
    from: "QUOTATION_SENT",
    to: "AWAITING_QUOTATION",
    userId: null,
    reason,
  });
  await notifyBoth(
    db,
    customerUserId,
    "quotation.manage",
    `Quotation for booking #${offer.BookingID} expired`,
    reason,
  );
  return true;
}

async function expireProposal(db: Db, offer: Offer, hours: number): Promise<boolean> {
  const customerUserId = await lockBookingIn(db, offer.BookingID, "SCHEDULE_PROPOSED");
  const result = await execute(
    db,
    `UPDATE BOOKING_SCHEDULE_HISTORY SET ProposalStatus = 'EXPIRED', ResponseAt = NOW()
     WHERE ScheduleHistoryID = ? AND ProposalStatus = 'PENDING' AND CreatedAt + INTERVAL ? HOUR <= NOW()`,
    [offer.OfferID, hours],
  );
  if (customerUserId === null || result.affectedRows !== 1) return false;
  const reason = "The proposed schedule expired without an answer";
  await changeBookingStatus(db, {
    bookingId: offer.BookingID,
    from: "SCHEDULE_PROPOSED",
    to: "PENDING_REVIEW",
    userId: null,
    reason,
  });
  await notifyBoth(
    db,
    customerUserId,
    "booking.review",
    `Schedule proposal for booking #${offer.BookingID} expired`,
    reason,
  );
  return true;
}

// Gives the customer's user ID, or null when the booking has moved on from the expected status.
async function lockBookingIn(db: Db, bookingId: number, status: string): Promise<number | null> {
  const row = await queryOne<{ UserID: number; BookingStatus: string }>(
    db,
    `SELECT c.UserID, b.BookingStatus FROM BOOKINGS b JOIN CUSTOMERS c ON c.CustomerID = b.CustomerID
     WHERE b.BookingID = ? FOR UPDATE`,
    [bookingId],
  );
  return row?.BookingStatus === status ? row.UserID : null;
}

async function notifyBoth(
  db: Db,
  customerUserId: number,
  staffPermission: string,
  title: string,
  reason: string,
) {
  const notice = {
    title,
    message: `${reason}. The booking is back with the studio.`,
    type: "BOOKING_STATUS",
  };
  await notifyUser(db, customerUserId, notice);
  await notifyPermissionHolders(db, staffPermission, notice);
}
