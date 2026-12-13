import { z } from "zod";
import { dateOnlySchema } from "../../lib/schemas.ts";
import { manilaToday } from "../../lib/time.ts";

// REPORT DATE RANGE
// Ranges are whole days in Asia/Manila, which is UTC+8 all year. `toUtcBounds` gives the UTC start of the first
// day and the UTC start of the day after the last, for comparing with stored UTC times.

export const rangeQuerySchema = z.object({ from: dateOnlySchema.optional(), to: dateOnlySchema.optional() });

export interface DateRange {
  from: string;
  to: string;
}

export interface UtcBounds {
  start: string;
  end: string;
}

export function resolveRange(query: z.infer<typeof rangeQuerySchema>): DateRange {
  const to = query.to ?? manilaToday();
  const from = query.from ?? firstOfMonthYearBefore(to);
  return from <= to ? { from, to } : { from: to, to: from };
}

export function toUtcBounds(range: DateRange): UtcBounds {
  const start = new Date(`${range.from}T00:00:00+08:00`);
  const end = new Date(`${range.to}T00:00:00+08:00`);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start: toMysql(start), end: toMysql(end) };
}

function firstOfMonthYearBefore(date: string): string {
  const [year = "2000", month = "01"] = date.split("-");
  const shifted = new Date(Date.UTC(Number(year) - 1, Number(month), 1));
  return shifted.toISOString().slice(0, 10);
}

function toMysql(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}
