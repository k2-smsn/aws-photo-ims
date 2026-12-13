import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DialogContext, type ConfirmOptions, type Dialogs, type PromptOptions } from "./dialog-context.ts";
import { Form } from "./form.tsx";
import { Button, Field, Input, TextArea } from "./ui.tsx";

// IN-APP DIALOGS
// `useDialog().prompt` and `useDialog().confirm` replace `window.prompt` and `window.confirm` with a modal that
// matches the site, labels its field, validates it like any other form, and returns focus to the button that
// opened it. Both return a promise: the text or null when cancelled, and true or false.

type Request = { id: number } & (
  | { kind: "prompt"; options: PromptOptions; resolve: (value: string | null) => void }
  | { kind: "confirm"; options: ConfirmOptions; resolve: (value: boolean) => void }
);

export function DialogProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null);
  const nextId = useRef(0);

  const prompt = useCallback(
    (options: PromptOptions) =>
      new Promise<string | null>((resolve) =>
        setRequest({ id: ++nextId.current, kind: "prompt", options, resolve }),
      ),
    [],
  );
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) =>
        setRequest({ id: ++nextId.current, kind: "confirm", options, resolve }),
      ),
    [],
  );
  const dialogs = useMemo<Dialogs>(() => ({ prompt, confirm }), [prompt, confirm]);

  function finish(answer: string | null) {
    if (!request) return;
    if (request.kind === "prompt") request.resolve(answer);
    else request.resolve(answer !== null);
    setRequest(null);
  }

  return (
    <DialogContext.Provider value={dialogs}>
      {children}
      {request && <ModalDialog key={request.id} request={request} onFinish={finish} />}
    </DialogContext.Provider>
  );
}

function ModalDialog({ request, onFinish }: { request: Request; onFinish: (answer: string | null) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(document.activeElement);
  const [value, setValue] = useState(request.kind === "prompt" ? (request.options.defaultValue ?? "") : "");

  useEffect(() => {
    const dialog = ref.current;
    const returnTo = opener.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (returnTo instanceof HTMLElement) returnTo.focus();
    };
  }, []);

  const { title, confirmLabel = "OK", danger = false } = request.options;
  return (
    <dialog
      ref={ref}
      aria-labelledby="app-dialog-title"
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl bg-white p-6 shadow-lift ring-1 ring-snow-200 backdrop:bg-snow-900/40 backdrop:backdrop-blur-sm"
      onCancel={(event) => {
        event.preventDefault();
        onFinish(null);
      }}
    >
      <Form className="space-y-4" onSubmit={() => onFinish(request.kind === "prompt" ? value.trim() : "")}>
        <h2 id="app-dialog-title" className="font-display text-lg font-semibold text-snow-900">
          {title}
        </h2>
        {request.kind === "confirm" && request.options.message && (
          <p className="text-sm text-snow-700">{request.options.message}</p>
        )}
        {request.kind === "prompt" && (
          <PromptField options={request.options} value={value} onChange={setValue} />
        )}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={() => onFinish(null)}>
            Cancel
          </Button>
          <Button type="submit" variant={danger ? "danger" : "primary"}>
            {confirmLabel}
          </Button>
        </div>
      </Form>
    </dialog>
  );
}

function PromptField({
  options,
  value,
  onChange,
}: {
  options: PromptOptions;
  value: string;
  onChange: (value: string) => void;
}) {
  const shared = {
    autoFocus: true,
    required: options.required ?? false,
    value,
    placeholder: options.placeholder,
    maxLength: options.maxLength,
  };
  return (
    <Field label={options.label} hint={options.hint}>
      {options.multiline ? (
        <TextArea {...shared} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <Input
          {...shared}
          inputMode={options.inputMode}
          pattern={options.pattern}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}
