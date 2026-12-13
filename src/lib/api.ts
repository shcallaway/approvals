/**
 * Browser side of the BFF: same-origin calls only. The session cookie is
 * httpOnly; the CSRF token from /api/session rides on every POST.
 */
import { useQuery } from "@tanstack/react-query";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly outcome?: string,
  ) {
    super(message);
  }
}

export interface SessionInfo {
  user: { email: string | null; name: string | null };
  csrf: string;
}

let csrf: string | null = null;
let onUnauthenticated: (() => void) | null = null;

export function setUnauthenticatedHandler(fn: () => void) {
  onUnauthenticated = fn;
}

export interface SessionState {
  session: SessionInfo | null;
  signInLabel?: string;
}

async function fetchSession(): Promise<SessionState> {
  const res = await fetch("/api/session", { credentials: "same-origin" });
  if (res.status === 401) {
    csrf = null;
    const body = (await res.json().catch(() => ({}))) as {
      signInLabel?: string;
    };
    return { session: null, signInLabel: body.signInLabel };
  }
  if (!res.ok)
    throw new ApiError(res.status, "session", "Session check failed");
  const body = (await res.json()) as SessionInfo & { signInLabel?: string };
  csrf = body.csrf;
  return { session: body, signInLabel: body.signInLabel };
}

export function useSession() {
  return useQuery({
    queryKey: ["session"],
    queryFn: fetchSession,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
}

export async function api<T>(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T> {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { accept: "application/json" };
  if (method === "POST") {
    headers["content-type"] = "application/json";
    if (csrf) headers["x-csrf-token"] = csrf;
  }
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers,
    credentials: "same-origin",
    body: method === "POST" ? JSON.stringify(init.body ?? {}) : undefined,
  });
  if (res.status === 401) {
    onUnauthenticated?.();
    throw new ApiError(401, "unauthenticated", "Signed out");
  }
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    outcome?: string;
  };
  if (!res.ok)
    throw new ApiError(
      res.status,
      body.error ?? "error",
      body.message ?? body.error ?? res.statusText,
      body.outcome,
    );
  return body as T;
}

export async function signOut(): Promise<void> {
  await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "same-origin",
    headers: csrf ? { "x-csrf-token": csrf } : {},
  });
  csrf = null;
  window.location.assign("/");
}

export function signInUrl(returnTo: string): string {
  return `/api/auth/login?return=${encodeURIComponent(returnTo)}`;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "already_decided")
      return `Already ${err.outcome ?? "decided"}.`;
    return err.message;
  }
  if (err instanceof Error) {
    if (err.name === "NotAllowedError") return "Passkey prompt was cancelled.";
    return err.message;
  }
  return "Something went wrong.";
}
