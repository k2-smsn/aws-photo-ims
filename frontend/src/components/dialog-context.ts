import { createContext, useContext } from "react";

// The dialogs `DialogProvider` in `dialog.tsx` offers to every page.

export interface PromptOptions {
  title: string;
  label: string;
  hint?: string;
  confirmLabel?: string;
  danger?: boolean;
  required?: boolean;
  multiline?: boolean;
  defaultValue?: string;
  placeholder?: string;
  maxLength?: number;
  inputMode?: "text" | "decimal" | "numeric";
  pattern?: string;
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
}

export interface Dialogs {
  prompt: (options: PromptOptions) => Promise<string | null>;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

export const DialogContext = createContext<Dialogs | null>(null);

export function useDialog(): Dialogs {
  const dialogs = useContext(DialogContext);
  if (!dialogs) throw new Error("useDialog needs a DialogProvider above it");
  return dialogs;
}
