import { z } from "zod";

// BUSINESS TIME
// Dates are stored in UTC, but the business runs on Philippine time, so "today" and "this year" are taken in
// Asia/Manila. Event dates are plain calendar dates without a time zone.

const MANILA = "Asia/Manila";

export function manilaToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: MANILA }).format(now);
}

export function manilaYear(now = new Date()): number {
  return Number(manilaToday(now).slice(0, 4));
}

// Event date and preferred times as the database stores them.
export const eventDateSchema = z.iso
  .date("Use the format YYYY-MM-DD")
  .refine((value) => value > manilaToday(), "The event date must be after today");

export const timeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "Use a time such as 14:30")
  .transform((value) => (value.length === 5 ? `${value}:00` : value));
