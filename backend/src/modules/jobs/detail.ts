import { getPool } from "../../db/pool.ts";
import { queryOne } from "../../db/query.ts";
import type { AuthContext } from "../../middleware/auth.ts";
import { listServiceHistory, type ServiceHistoryRow } from "../transactions/repo.ts";
import { jobNotFound } from "./claim-service.ts";
import { findJob, listClaimHistory, type ClaimHistoryRow, type JobRow } from "./repo.ts";

// JOB DETAIL
// Anyone who may browse the pool sees an AVAILABLE job. The assigned employee and managers also see held and
// finished jobs, the claim history and the customer's contact details.

export interface JobDetail {
  job: JobRow;
  contact: { CustomerName: string; PhoneNumber: string | null; Email: string } | null;
  claimHistory: ClaimHistoryRow[];
  statusHistory: ServiceHistoryRow[];
}

const MANAGER_PERMISSIONS = ["job.intervene", "transaction.manage"];

export async function getJobDetail(auth: AuthContext, transactionId: number): Promise<JobDetail> {
  const db = getPool();
  const job = await findJob(db, transactionId);
  if (!job) throw jobNotFound();
  const involved = isManager(auth) || (auth.employeeId !== null && job.EmployeeID === auth.employeeId);
  if (!involved && !(job.TransactionStatus === "AVAILABLE" && auth.permissions.has("job.view.pool")))
    throw jobNotFound();
  return {
    job,
    contact: involved ? await findContact(job.CustomerID) : null,
    claimHistory: involved ? await listClaimHistory(db, transactionId) : [],
    statusHistory: involved ? await listServiceHistory(db, transactionId) : [],
  };
}

export function isManager(auth: AuthContext): boolean {
  return MANAGER_PERMISSIONS.some((code) => auth.permissions.has(code));
}

async function findContact(customerId: number) {
  return (await queryOne<{ CustomerName: string; PhoneNumber: string | null; Email: string }>(
    getPool(),
    `SELECT c.FullName AS CustomerName, c.PhoneNumber, u.Email FROM CUSTOMERS c JOIN USER_ACCOUNTS u ON u.UserID = c.UserID
     WHERE c.CustomerID = ?`,
    [customerId],
  ))!;
}
