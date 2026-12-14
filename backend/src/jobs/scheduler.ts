import cron from "node-cron";
import { expireUnusedCheckouts } from "./expire-checkouts.ts";
import { expireUnpaidDeposits } from "./expire-deposits.ts";
import { expireOffers } from "./expire-offers.ts";
import { refreshPendingRefunds } from "./refresh-refunds.ts";

// SCHEDULED JOBS
// Runs inside the API process every minute, since the app runs as a single server. A run is skipped while the
// previous one is still going, and a failing job is logged without stopping the others.

export interface ScheduledJob {
  name: string;
  run: () => Promise<number>;
}

export const SCHEDULED_JOBS: ScheduledJob[] = [
  { name: "expire unpaid deposits", run: expireUnpaidDeposits },
  { name: "expire unused checkouts", run: expireUnusedCheckouts },
  { name: "expire offers", run: expireOffers },
  { name: "refresh pending refunds", run: refreshPendingRefunds },
];

export function startScheduler(): () => void {
  let running = false;
  const task = cron.schedule("* * * * *", async () => {
    if (running) return;
    running = true;
    await runAllJobs().finally(() => {
      running = false;
    });
  });
  return () => void task.stop();
}

export async function runAllJobs(): Promise<void> {
  for (const job of SCHEDULED_JOBS) {
    await runJob(job);
  }
}

async function runJob(job: ScheduledJob): Promise<void> {
  try {
    const count = await job.run();
    if (count > 0) console.log(`Scheduled job "${job.name}" handled ${count}`);
  } catch (error) {
    console.error(`Scheduled job "${job.name}" failed`, error);
  }
}
