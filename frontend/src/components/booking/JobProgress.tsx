import { Card } from "../ui.tsx";

// Where a confirmed booking's job stands, in the customer's words. Each job status maps to one step, so the customer
// sees the shoot and the editing move forward before the photos arrive. Nothing shows before the deposit is paid
// or once the deal is cancelled, because there is no job to follow then.
export function JobProgress({ transactionStatus }: { transactionStatus: string }) {
  const current = currentStep(transactionStatus);
  if (current === null) return null;
  return (
    <Card>
      <h2 className="mb-3 text-lg font-semibold">Progress</h2>
      <ol className="grid gap-3 text-sm sm:grid-cols-6 sm:gap-2">
        {STEPS.map((step, index) => (
          <ProgressStep key={step.label} step={step} state={stepState(index, current)} />
        ))}
      </ol>
    </Card>
  );
}

interface Step {
  label: string;
  detail: string;
}

type StepState = "done" | "current" | "next";

const STEPS: Step[] = [
  { label: "Booked", detail: "Deposit paid, waiting for a photographer" },
  { label: "Photographer assigned", detail: "A photographer has your date" },
  { label: "Shoot day", detail: "The shoot is under way" },
  { label: "Editing", detail: "Your photos are being edited" },
  { label: "Final quality check", detail: "The studio reviews the photos before release" },
  { label: "Delivered", detail: "Your photos are ready to download" },
];

const STEP_OF_STATUS: Record<string, number> = {
  AVAILABLE: 0,
  CLAIMED: 1,
  IN_PROGRESS: 2,
  POST_PROCESSING: 3,
  READY_FOR_DELIVERY: 4,
  COMPLETED: 5,
};

function currentStep(transactionStatus: string): number | null {
  return STEP_OF_STATUS[transactionStatus] ?? null;
}

// The last step is done, not current, once the photos are delivered.
function stepState(index: number, current: number): StepState {
  const delivered = current === STEPS.length - 1;
  if (index < current || (index === current && delivered)) return "done";
  return index === current ? "current" : "next";
}

const MARKER_CLASS: Record<StepState, string> = {
  done: "border-glacier-600 bg-glacier-600 text-white",
  current: "border-glacier-600 bg-white text-glacier-700 ring-4 ring-glacier-100",
  next: "border-snow-300 bg-white text-snow-400",
};

function ProgressStep({ step, state }: { step: Step; state: StepState }) {
  return (
    <li
      aria-current={state === "current" ? "step" : undefined}
      className="flex items-start gap-3 sm:flex-col sm:gap-2"
    >
      <span
        aria-hidden="true"
        className={`mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 ${MARKER_CLASS[state]}`}
      />
      <span>
        <span className={`block font-medium ${state === "next" ? "text-snow-400" : "text-snow-900"}`}>
          {step.label}
          <span className="sr-only">{STATE_TEXT[state]}</span>
        </span>
        {state === "current" && <span className="block text-xs text-snow-600">{step.detail}</span>}
      </span>
    </li>
  );
}

const STATE_TEXT: Record<StepState, string> = {
  done: " (done)",
  current: " (current step)",
  next: "",
};
