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

// Text may hold any letters, punctuation, tabs and line breaks. Other control characters, such as a null byte,
// never come from a person typing and could break emails, logs and CSV exports, so they are refused.
const CONTROL_MESSAGE = "Remove the hidden control characters from this field";

export function requiredText(max: number) {
  return z
    .string()
    .trim()
    .min(1, "This field is required")
    .max(max)
    .refine(hasNoControlCharacters, CONTROL_MESSAGE);
}

// Blank strings become null, so an emptied form field clears the column.
export function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .refine(hasNoControlCharacters, CONTROL_MESSAGE)
    .nullish()
    .transform((value) => (value ? value : null));
}

function hasNoControlCharacters(value: string): boolean {
  return ![...value].some(isControlCharacter);
}

const TAB = 9;
const LINE_FEED = 10;
const CARRIAGE_RETURN = 13;

function isControlCharacter(character: string): boolean {
  const code = character.charCodeAt(0);
  const allowed = code === TAB || code === LINE_FEED || code === CARRIAGE_RETURN;
  return (code < 32 || code === 127) && !allowed;
}

// A phone number is digits with the usual separators (spaces, dashes, dots and brackets) and an optional leading
// plus. It holds 7 to 15 digits, 15 being the longest international number.
export const optionalPhoneSchema = optionalText(30).refine(
  (value) => value === null || isPhoneNumber(value),
  "Enter a phone number using digits, spaces, dashes or a leading +",
);

function isPhoneNumber(value: string): boolean {
  const digits = value.replace(/\D/g, "").length;
  return /^\+?[\d\s().-]+$/.test(value) && digits >= 7 && digits <= 15;
}

export const dateOnlySchema = z.iso.date("Use the format YYYY-MM-DD");
