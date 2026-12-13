import type { ServiceHistory } from "./transaction-types.ts";

export interface Job {
  TransactionID: number;
  BookingID: number;
  EmployeeID: number | null;
  EmployeeName: string | null;
  TransactionStatus: string;
  WorkStartedAt: string | null;
  CompletedAt: string | null;
  ServiceNameSnapshot: string | null;
  BookingType: string;
  CustomRequestDescription: string | null;
  EventType: string;
  EventDate: string;
  PreferredStartTime: string;
  PreferredEndTime: string;
  EventLocation: string;
  ParticipantCount: number | null;
  CustomerInstructions: string | null;
}

export interface ClaimHistory {
  ClaimID: number;
  EmployeeID: number;
  EmployeeName: string;
  ActionByEmail: string;
  ActionType: string;
  Reason: string | null;
  ActionAt: string;
}

export interface JobDetail {
  job: Job;
  contact: { CustomerName: string; PhoneNumber: string | null; Email: string } | null;
  claimHistory: ClaimHistory[];
  statusHistory: ServiceHistory[];
}

export interface EmployeeOption {
  EmployeeID: number;
  FullName: string;
  JobTitle: string | null;
  Email: string;
}

// The next step the assigned employee may take, matching the API's forward-only path.
export const NEXT_STEP: Record<string, { status: string; label: string } | undefined> = {
  CLAIMED: { status: "IN_PROGRESS", label: "Start the shoot" },
  IN_PROGRESS: { status: "POST_PROCESSING", label: "Shoot done, start editing" },
};

export function jobTitle(job: Job): string {
  return job.ServiceNameSnapshot ?? `Custom: ${job.EventType}`;
}
