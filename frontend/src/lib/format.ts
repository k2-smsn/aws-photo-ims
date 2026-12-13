// DISPLAY FORMATS
// The API sends times in UTC; the business runs on Philippine time, so every time is shown in Asia/Manila.

const MANILA = "Asia/Manila";

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: MANILA,
  }).format(new Date(value));
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+08:00`) : new Date(value);
  return new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: MANILA }).format(date);
}

// Money arrives as a DECIMAL string such as "1500.00" and is shown without passing through float arithmetic.
export function formatMoney(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const [whole = "0", cents = "00"] = value.split(".");
  const negative = whole.startsWith("-");
  const digits = negative ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}PHP ${grouped}.${cents.padEnd(2, "0").slice(0, 2)}`;
}

export function todayInManila(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: MANILA }).format(new Date());
}
