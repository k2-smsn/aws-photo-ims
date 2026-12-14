// API CLIENT
// Every call sends the session cookie and expects JSON. A failed call throws `ApiError` with the code and
// message from the API error body.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, buildInit(method, body));
  const payload = await readJson(response);
  if (!response.ok) throw toApiError(response.status, payload);
  return payload as T;
}

export const api = {
  get: <T>(path: string) => apiRequest<T>("GET", path),
  post: <T>(path: string, body?: unknown) => apiRequest<T>("POST", path, body),
  put: <T>(path: string, body?: unknown) => apiRequest<T>("PUT", path, body),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>("PATCH", path, body),
  delete: <T>(path: string) => apiRequest<T>("DELETE", path),
};

interface ErrorPayload {
  error?: { code?: string; message?: string; details?: unknown };
}

function buildInit(method: string, body: unknown): RequestInit {
  const init: RequestInit = { method, credentials: "include", headers: { Accept: "application/json" } };
  if (body === undefined) return init;
  return {
    ...init,
    headers: { ...init.headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

// A proxy in front of the API, such as CloudFront while the API is down, may answer with an HTML page. That
// counts as no body, so the caller gets a plain "Request failed" error instead of a parse error.
async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  return parseOrNull(text);
}

function parseOrNull(text: string): unknown {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function toApiError(status: number, payload: unknown): ApiError {
  const error = (payload as ErrorPayload | null)?.error;
  return new ApiError(
    status,
    error?.code ?? "HTTP_ERROR",
    error?.message ?? `Request failed (${status})`,
    error?.details,
  );
}
