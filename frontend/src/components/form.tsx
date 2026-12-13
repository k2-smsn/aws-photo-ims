import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError } from "../api/client.ts";
import { FormProblems, type FieldProblem } from "./form-problems.ts";
import { Alert } from "./ui.tsx";

// FORMS THAT NEVER FAIL SILENTLY
// `Form` replaces the browser's own validation bubbles, which are easy to miss and never show for a field that is
// hidden. On submit it checks every field itself; a problem shows under its field, a short list at the top of the form names
// the fields, and the first one is scrolled into view and focused. A validation error from the API is shown the
// same way when its path matches a field's `name`, and any other API error is scrolled into view.

type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function Form({
  onSubmit,
  error,
  className,
  children,
}: {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  error?: unknown;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [problems, setProblems] = useState<FieldProblem[]>([]);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const form = ref.current;
    if (!form || !error) return;
    const found = serverProblems(form, error);
    setProblems(found);
    setChecked(false);
    revealFirstProblem(form, found);
  }, [error]);

  useEffect(() => {
    const form = ref.current;
    if (form) markInvalidControls(form, problems);
  }, [problems]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = browserProblems(event.currentTarget);
    setProblems(found);
    setChecked(found.length > 0);
    if (found.length > 0) return revealFirstProblem(event.currentTarget, found);
    onSubmit(event);
  }

  function clearProblemOf(target: EventTarget) {
    setProblems((current) => current.filter((problem) => problem.element !== target));
  }

  return (
    <form
      ref={ref}
      noValidate
      className={className}
      onSubmit={handleSubmit}
      onInput={(event) => clearProblemOf(event.target)}
      onChange={(event) => clearProblemOf(event.target)}
    >
      <FormProblems.Provider value={problems}>
        {checked && problems.length > 0 && <ProblemSummary problems={problems} />}
        {children}
      </FormProblems.Provider>
    </form>
  );
}

function ProblemSummary({ problems }: { problems: FieldProblem[] }) {
  const names = problems.map((problem) => fieldName(problem.element));
  return (
    <div role="alert" className="sm:col-span-full">
      <Alert>
        Please check {names.length === 1 ? "this field" : "these fields"}: {names.join(", ")}.
      </Alert>
    </div>
  );
}

// Every invalid field the browser would have refused, with the browser's own message.
function browserProblems(form: HTMLFormElement): FieldProblem[] {
  return controlsOf(form)
    .filter((control) => !control.disabled && !control.validity.valid)
    .map((control) => ({ element: control, message: control.validationMessage }));
}

// The API's field messages whose path names a field of this form.
function serverProblems(form: HTMLFormElement, error: unknown): FieldProblem[] {
  if (!(error instanceof ApiError) || !Array.isArray(error.details)) return [];
  const details = error.details as { path?: string; message?: string }[];
  return details.flatMap((detail) => {
    const control = controlsOf(form).find((candidate) => candidate.name && candidate.name === detail.path);
    return control
      ? [{ element: control, message: detail.message ?? "Check this field.", path: detail.path }]
      : [];
  });
}

function controlsOf(form: HTMLFormElement): FormControl[] {
  return Array.from(form.elements).filter(
    (element): element is FormControl =>
      element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLTextAreaElement,
  );
}

// Sets `aria-invalid` on the fields with a problem and clears it on the others, which also colors their border.
function markInvalidControls(form: HTMLFormElement, problems: FieldProblem[]): void {
  for (const control of controlsOf(form)) {
    const invalid = problems.some((problem) => problem.element === control);
    if (invalid) control.setAttribute("aria-invalid", "true");
    else control.removeAttribute("aria-invalid");
  }
}

// Focuses the first field with a problem. When no field has one, it brings the error message into view: the
// form's own, or the page's for a small form whose error shows at the top of the page.
function revealFirstProblem(form: HTMLFormElement, problems: FieldProblem[]): void {
  const first =
    problems[0]?.element ??
    form.querySelector<HTMLElement>('[role="alert"]') ??
    document.querySelector<HTMLElement>('[role="alert"]');
  if (!first) return;
  first.scrollIntoView({ block: "center", behavior: "smooth" });
  if (problems[0]) problems[0].element.focus({ preventScroll: true });
}

// The visible label of a field, for the summary at the top of the form.
function fieldName(element: HTMLElement): string {
  const label = element.closest("label")?.querySelector("[data-field-label]")?.textContent;
  return label ?? element.getAttribute("aria-label") ?? element.getAttribute("name") ?? "a field";
}
