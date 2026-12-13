import { z } from "zod";

// SHARED INPUT SCHEMAS
// Emails are trimmed and lowercased so one address cannot register twice in different letter cases. Passwords
// stop at 72 characters because bcrypt ignores everything after 72 bytes.

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address").max(255));

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use at most 72 characters");

export const idParamSchema = z.object({ id: z.coerce.number().int().positive() });

export function requiredText(max: number) {
  return z.string().trim().min(1, "This field is required").max(max);
}

// Blank strings become null, so an emptied form field clears the column.
export function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null));
}

export const dateOnlySchema = z.iso.date("Use the format YYYY-MM-DD");
