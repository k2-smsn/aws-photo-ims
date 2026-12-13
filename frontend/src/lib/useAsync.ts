import { useCallback, useEffect, useRef, useState } from "react";

// Loads data when the component mounts, when any value in `deps` changes, and when `reload` is called. State is
// only set from the finished request, and an answer that arrives after a newer request started is dropped.
export function useAsync<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<LoadState<T>>({ data: undefined, error: null, loadedKey: null });
  const [version, setVersion] = useState(0);
  const loadRef = useRef(load);
  const key = JSON.stringify([...deps, version]);

  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    let current = true;
    loadRef.current().then(
      (data) => current && setState({ data, error: null, loadedKey: key }),
      (error: unknown) => current && setState((previous) => ({ ...previous, error, loadedKey: key })),
    );
    return () => {
      current = false;
    };
  }, [key]);

  const reload = useCallback(async () => {
    setVersion((value) => value + 1);
  }, []);

  return { data: state.data, error: state.error, loading: state.loadedKey !== key, reload };
}

interface LoadState<T> {
  data: T | undefined;
  error: unknown;
  loadedKey: string | null;
}
