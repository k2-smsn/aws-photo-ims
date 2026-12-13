import { createContext, useContext } from "react";

// The field problems of the surrounding `Form`, shared with `Field` and `ErrorAlert` in `ui.tsx`.

export interface FieldProblem {
  element: HTMLElement;
  message: string;
  path?: string;
}

export const FormProblems = createContext<FieldProblem[]>([]);

export function useFormProblems(): FieldProblem[] {
  return useContext(FormProblems);
}
