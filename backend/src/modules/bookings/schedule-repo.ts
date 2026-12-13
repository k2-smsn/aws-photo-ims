import type { Db } from "../../db/query.ts";
import { execute, queryOne, queryRows } from "../../db/query.ts";

// SCHEDULE PROPOSALS
// BOOKING_SCHEDULE_HISTORY keeps every proposal with the schedule it would replace, so the old schedule stays on
// record after the customer accepts. A proposal expires after SCHEDULE_PROPOSAL_EXPIRY_HOURS.

export interface ProposalRow {
  ScheduleHistoryID: number;
  BookingID: number;
  ProposedByUserID: number;
  PreviousEventDate: string;
  PreviousStartTime: string;
  PreviousEndTime: string;
  ProposedEventDate: string;
  ProposedStartTime: string;
  ProposedEndTime: string;
  ProposalStatus: "PENDING" | "ACCEPTED" | "REJECTED" | "EXPIRED" | "WITHDRAWN";
  ResponseAt: Date | null;
  CreatedAt: Date;
}

export interface NewProposal {
  bookingId: number;
  proposedByUserId: number;
  previous: { eventDate: string; startTime: string; endTime: string };
  proposed: { eventDate: string; startTime: string; endTime: string };
}

export async function insertProposal(db: Db, proposal: NewProposal): Promise<number> {
  const result = await execute(
    db,
    `INSERT INTO BOOKING_SCHEDULE_HISTORY (BookingID, ProposedByUserID, PreviousEventDate, PreviousStartTime,
       PreviousEndTime, ProposedEventDate, ProposedStartTime, ProposedEndTime)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      proposal.bookingId,
      proposal.proposedByUserId,
      proposal.previous.eventDate,
      proposal.previous.startTime,
      proposal.previous.endTime,
      proposal.proposed.eventDate,
      proposal.proposed.startTime,
      proposal.proposed.endTime,
    ],
  );
  return result.insertId;
}

export async function findPendingProposal(db: Db, bookingId: number): Promise<ProposalRow | undefined> {
  return queryOne<ProposalRow>(
    db,
    `SELECT * FROM BOOKING_SCHEDULE_HISTORY WHERE BookingID = ? AND ProposalStatus = 'PENDING'
     ORDER BY ScheduleHistoryID DESC LIMIT 1 FOR UPDATE`,
    [bookingId],
  );
}

export async function isProposalExpired(db: Db, proposalId: number, lifetimeHours: number): Promise<boolean> {
  const row = await queryOne<{ expired: number }>(
    db,
    "SELECT CreatedAt + INTERVAL ? HOUR <= NOW() AS expired FROM BOOKING_SCHEDULE_HISTORY WHERE ScheduleHistoryID = ?",
    [lifetimeHours, proposalId],
  );
  return Boolean(row?.expired);
}

export async function closeProposal(
  db: Db,
  proposalId: number,
  status: ProposalRow["ProposalStatus"],
): Promise<void> {
  await execute(
    db,
    "UPDATE BOOKING_SCHEDULE_HISTORY SET ProposalStatus = ?, ResponseAt = NOW() WHERE ScheduleHistoryID = ?",
    [status, proposalId],
  );
}

export async function withdrawPendingProposals(db: Db, bookingId: number): Promise<void> {
  await execute(
    db,
    `UPDATE BOOKING_SCHEDULE_HISTORY SET ProposalStatus = 'WITHDRAWN', ResponseAt = NOW()
     WHERE BookingID = ? AND ProposalStatus = 'PENDING'`,
    [bookingId],
  );
}

export async function listProposals(db: Db, bookingId: number): Promise<ProposalRow[]> {
  return queryRows<ProposalRow>(
    db,
    "SELECT * FROM BOOKING_SCHEDULE_HISTORY WHERE BookingID = ? ORDER BY ScheduleHistoryID",
    [bookingId],
  );
}
