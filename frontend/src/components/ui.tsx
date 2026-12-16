import {
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { ApiError } from "../api/client.ts";
import { useFormProblems } from "./form-problems.ts";

// SHARED FORM AND LAYOUT PIECES
// Every page builds on these, so the theme in `frontend/src/index.css` reaches the whole app from here.

export function PageTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <h1 className="font-display text-3xl font-semibold tracking-tight text-snow-900 sm:text-4xl">
        {children}
      </h1>
      {action}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-2xl border border-white/80 bg-white/90 p-6 shadow-soft ring-1 ring-snow-200/70 backdrop-blur-sm ${className}`}
    >
      {children}
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "danger";

const BUTTON_BASE =
  "inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-glacier-500 disabled:cursor-not-allowed disabled:opacity-50";

const BUTTON_STYLES: Record<ButtonVariant, string> = {
  primary:
    "bg-linear-to-r from-glacier-500 to-glacier-600 text-white shadow-ice hover:brightness-110 active:brightness-95",
  secondary: "border border-snow-300 bg-white text-snow-800 shadow-sm hover:border-snow-400 hover:bg-snow-50",
  danger: "border border-red-200 bg-white text-red-700 shadow-sm hover:border-red-300 hover:bg-red-50",
};

// The classes of a button, for a link that should look like one.
export function buttonClass(variant: ButtonVariant = "primary", className = ""): string {
  return `${BUTTON_BASE} ${BUTTON_STYLES[variant]} ${className}`;
}

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button className={buttonClass(variant, className)} {...props} />;
}

// A labelled control. Inside a `Form`, the field's problem shows under it in place of the hint.
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  const [labelElement, setLabelElement] = useState<HTMLLabelElement | null>(null);
  const problem = useFormProblems().find((candidate) => labelElement?.contains(candidate.element));
  return (
    <label ref={setLabelElement} className="block space-y-1.5">
      <span data-field-label className="text-sm font-medium text-snow-700">
        {label}
      </span>
      {children}
      {problem ? (
        <span className="block text-xs font-medium text-red-700">{problem.message}</span>
      ) : (
        hint && <span className="block text-xs text-snow-500">{hint}</span>
      )}
    </label>
  );
}

const CONTROL =
  "w-full rounded-xl border border-snow-300 bg-white/95 px-3.5 py-2.5 text-sm text-snow-900 shadow-xs transition placeholder:text-snow-400 focus:border-glacier-400 focus:outline-none focus:ring-4 focus:ring-glacier-100 aria-[invalid=true]:border-red-400 aria-[invalid=true]:ring-red-100";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={CONTROL} {...props} />;
}

// A password box with a button that shows or hides what was typed.
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="relative block">
      <input className={`${CONTROL} pr-16`} type={visible ? "text" : "password"} {...props} />
      <button
        type="button"
        className="absolute inset-y-0 right-0 rounded-r-xl px-3 text-xs font-semibold text-glacier-700 hover:text-glacier-900 focus-visible:outline-2 focus-visible:outline-glacier-500"
        aria-pressed={visible}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? "Hide" : "Show"}
        <span className="sr-only"> password</span>
      </button>
    </span>
  );
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={CONTROL} rows={3} {...props} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={CONTROL} {...props} />;
}

const ALERT_STYLES = {
  error: "border-red-200 bg-red-50 text-red-800",
  success: "border-pine-200 bg-pine-50 text-pine-800",
  info: "border-dusk-200 bg-dusk-50 text-dusk-800",
};

export function Alert({
  kind = "error",
  role,
  children,
}: {
  kind?: "error" | "success" | "info";
  role?: "alert" | "status";
  children: ReactNode;
}) {
  return (
    <div role={role} className={`rounded-xl border px-4 py-3 text-sm ${ALERT_STYLES[kind]}`}>
      {children}
    </div>
  );
}

// Shows an API error with its field messages, or nothing when there is no error. Inside a `Form`, messages
// already shown under their field are left out here.
export function ErrorAlert({ error }: { error: unknown }) {
  const shownAtField = new Set(useFormProblems().map((problem) => problem.path));
  if (!error) return null;
  if (!(error instanceof ApiError))
    return <Alert role="alert">Something went wrong. Please try again.</Alert>;
  const allDetails = Array.isArray(error.details)
    ? (error.details as { path: string; message: string }[])
    : [];
  const details = allDetails.filter((detail) => !shownAtField.has(detail.path));
  return (
    <Alert role="alert">
      <p>{error.message}</p>
      {details.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {details.map((detail) => (
            <li key={`${detail.path}-${detail.message}`}>
              {detail.path ? `${detail.path}: ` : ""}
              {detail.message}
            </li>
          ))}
        </ul>
      )}
    </Alert>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-wide ${badgeTone(status)}`}
    >
      <span className="size-1.5 rounded-full bg-current opacity-70" aria-hidden="true" />
      {status.replaceAll("_", " ")}
    </span>
  );
}

// Badge colors by meaning, the same for every status column: stopped, waiting on someone, done, or in motion.
// Waiting is checked before done, because `UNPAID` and `PARTIALLY_PAID` both contain `PAID`.
const STOPPED = [
  "CANCELLED",
  "REJECTED",
  "EXPIRED",
  "VOID",
  "FAILED",
  "WITHDRAWN",
  "REPLACED",
  "SUPERSEDED",
  "CLOSED",
];
const WAITING = [
  "PENDING",
  "AWAITING",
  "OPEN",
  "SENT",
  "SUBMITTED",
  "PROPOSED",
  "UNPAID",
  "PARTIALLY",
  "REQUESTED",
];
const DONE = [
  "COMPLETED",
  "PAID",
  "ACCEPTED",
  "APPROVED",
  "RELEASED",
  "ACKNOWLEDGED",
  "SUCCEEDED",
  "RESOLVED",
];

function badgeTone(status: string): string {
  if (matchesAny(status, STOPPED)) return "bg-snow-100 text-snow-600";
  if (matchesAny(status, WAITING)) return "bg-glow-100 text-glow-800";
  if (matchesAny(status, DONE)) return "bg-pine-100 text-pine-800";
  return "bg-dusk-100 text-dusk-700";
}

function matchesAny(status: string, words: string[]): boolean {
  return words.some((word) => status.includes(word));
}

// The line a page or section shows while its first data is on the way, so an empty space is not read as "none".
export function Loading() {
  return (
    <p role="status" className="text-snow-500">
      Loading...
    </p>
  );
}

// A table of rows. While `loading` and no rows are shown yet, the body says "Loading..." so the bare headers are
// not read as an empty list; on a reload the old rows stay until the new ones arrive. When the rows have loaded
// and there are none, it says so in place of an empty body; `empty` changes the text, and null leaves it out for
// a page that explains the empty list itself.
export function Table({
  headers,
  children,
  empty = "Nothing to show yet.",
  loading = false,
}: {
  headers: string[];
  children: ReactNode;
  empty?: ReactNode;
  loading?: boolean;
}) {
  const note = tableNote(children, loading, empty);
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/80 bg-white/90 shadow-soft ring-1 ring-snow-200/70">
      <table className="min-w-full divide-y divide-snow-200 text-sm">
        <thead className="bg-snow-50/80">
          <tr>
            {headers.map((header) => (
              <th
                key={header}
                className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-snow-500"
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-snow-100">
          {children}
          {note !== null && (
            <tr>
              <td
                colSpan={headers.length}
                role={loading ? "status" : undefined}
                className="px-4 py-6 text-center text-sm text-snow-500"
              >
                {note}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

// Rows that are still undefined have not arrived, or failed to load, which the page shows in its own alert.
function tableNote(rows: ReactNode, loading: boolean, empty: ReactNode): ReactNode {
  const loadedEmpty = Array.isArray(rows) && rows.length === 0;
  if (loading && (rows === undefined || loadedEmpty)) return "Loading...";
  return loadedEmpty ? empty : null;
}

export function Td({
  children,
  className = "",
  colSpan,
}: {
  children?: ReactNode;
  className?: string;
  colSpan?: number;
}) {
  return (
    <td colSpan={colSpan} className={`px-4 py-3 align-top ${className}`}>
      {children}
    </td>
  );
}
