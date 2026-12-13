import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { request, type APIRequestContext } from "@playwright/test";
import { TARGETS, apiUrl, runDir, type Account, type Target } from "./env.ts";

// API CLIENT
// Tests set up what a checklist step needs through the same API the pages call, then check the step itself in the
// browser. A login lasts eight hours and the API allows ten login attempts per address in fifteen minutes, so each
// account logs in once per run and its session cookie is kept in `e2e/.run/<target>/sessions.json`, where the
// browser contexts pick it up too.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
    request: string,
  ) {
    super(`${request} answered ${status}: ${JSON.stringify(body)}`);
  }
}

export interface ApiAnswer<T> {
  status: number;
  body: T;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export class Api {
  private static readonly open = new Set<APIRequestContext>();

  private constructor(private readonly context: APIRequestContext) {
    Api.open.add(context);
  }

  // Closes every client made during a test; the test fixture calls it afterwards.
  static async disposeAll(): Promise<void> {
    const contexts = [...Api.open];
    Api.open.clear();
    await Promise.all(contexts.map((context) => context.dispose()));
  }

  // A client for an account, logged in with its cached session.
  static async as(account: Account, target: Target = TARGETS.main): Promise<Api> {
    const cookie = await sessionCookie(account, target);
    return new Api(await newContext(target, cookie));
  }

  static async visitor(target: Target = TARGETS.main): Promise<Api> {
    return new Api(await newContext(target, null));
  }

  get<T = Record<string, unknown>>(path: string): Promise<T> {
    return this.call<T>("GET", path);
  }

  post<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T> {
    return this.call<T>("POST", path, body);
  }

  put<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T> {
    return this.call<T>("PUT", path, body);
  }

  patch<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T> {
    return this.call<T>("PATCH", path, body);
  }

  // Sends the request and returns the status and body without judging them, for steps that expect a refusal.
  async send<T = Record<string, unknown>>(
    method: Method,
    path: string,
    body?: unknown,
  ): Promise<ApiAnswer<T>> {
    const response = await this.context.fetch(`/api${path}`, { method, data: body });
    const text = await response.text();
    return { status: response.status(), body: (text ? JSON.parse(text) : null) as T };
  }

  // Sends raw bytes, such as a delivery file to its signed upload URL.
  async upload(url: string, bytes: Buffer): Promise<number> {
    const response = await this.context.put(url, {
      data: bytes,
      headers: { "Content-Type": "application/zip" },
    });
    return response.status();
  }

  private async call<T>(method: Method, path: string, body?: unknown): Promise<T> {
    const answer = await this.send<T>(method, path, body);
    if (answer.status >= 300) throw new ApiError(answer.status, answer.body, `${method} ${path}`);
    return answer.body;
  }
}

// SESSIONS
export async function sessionCookie(account: Account, target: Target): Promise<string> {
  const cached = readSessions(target)[account.email];
  if (cached) return cached;
  const cookie = await logIn(account, target);
  writeSessions(target, { ...readSessions(target), [account.email]: cookie });
  return cookie;
}

// Forgets a cached login, for a test that changes how the account logs in.
export function forgetSession(account: Account, target: Target = TARGETS.main): void {
  const { [account.email]: _, ...rest } = readSessions(target);
  writeSessions(target, rest);
}

export function sessionState(cookie: string) {
  return {
    cookies: [
      {
        name: "session",
        value: cookie,
        domain: "localhost",
        path: "/",
        expires: Math.floor(Date.now() / 1000) + 8 * 3600,
        httpOnly: true,
        secure: false,
        sameSite: "Lax" as const,
      },
    ],
    origins: [],
  };
}

async function logIn(account: Account, target: Target): Promise<string> {
  const context = await newContext(target, null);
  try {
    const response = await context.post("/api/auth/login", {
      data: { email: account.email, password: account.password },
    });
    if (!response.ok())
      throw new ApiError(response.status(), await response.json(), `login ${account.email}`);
    const state = await context.storageState();
    const cookie = state.cookies.find((entry) => entry.name === "session");
    if (!cookie) throw new Error(`The login of ${account.email} set no session cookie`);
    return cookie.value;
  } finally {
    await context.dispose();
  }
}

async function newContext(target: Target, cookie: string | null): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: apiUrl(target),
    storageState: cookie ? sessionState(cookie) : undefined,
  });
}

function sessionsFile(target: Target): string {
  return join(runDir(target), "sessions.json");
}

function readSessions(target: Target): Record<string, string> {
  const file = sessionsFile(target);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};
}

function writeSessions(target: Target, sessions: Record<string, string>): void {
  writeFileSync(sessionsFile(target), JSON.stringify(sessions, null, 2));
}
