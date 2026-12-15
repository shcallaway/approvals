import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { ApprovalList } from "@shcallaway/approvals-protocol";
import type { AutoApproveState, AutoApproveWindow } from "../gen/api";
import { api } from "./api";
import { splitOperation } from "./format";

export const AUTO_APPROVE_KEY = ["auto-approve"] as const;

export type WindowKind = "ai" | "all";

/** Exactly one is always in force: Manual is the absence of a window. */
export type Mode = "manual" | WindowKind;

export const MODE_TITLES: Record<Mode, string> = {
  manual: "Manual",
  ai: "AI review",
  all: "Everything",
};

export const DURATIONS = [
  { seconds: 7200, label: "2 hours" },
  { seconds: 28_800, label: "8 hours" },
  { seconds: 86_400, label: "24 hours" },
  { seconds: null, label: "Until I turn it off" },
] as const;

/** The window in force, the calls windows ran, and the servers one can cover. */
export function useAutoApprove() {
  return useQuery({
    queryKey: AUTO_APPROVE_KEY,
    queryFn: () => api<AutoApproveState>("/auto-approve"),
    // New calls show up while a window runs; an idle inbox stays quiet.
    refetchInterval: (q) => (q.state.data?.window ? 10_000 : 60_000),
  });
}

/**
 * The mode in force. A window past its end counts as Manual straight away
 * and the state is re-read once, so an expired window never lingers.
 */
export function useLiveMode() {
  const query = useAutoApprove();
  const queryClient = useQueryClient();
  const win: AutoApproveWindow | null = query.data?.window ?? null;
  const expiresAt = win?.expires_at ?? null;
  const now = useNow(expiresAt !== null);
  const left =
    expiresAt === null ? null : Math.ceil((Date.parse(expiresAt) - now) / 1000);
  const expired = left !== null && left <= 0;
  const winId = win?.id;

  useEffect(() => {
    if (!expired || !winId) return;
    void queryClient.invalidateQueries({ queryKey: AUTO_APPROVE_KEY });
  }, [expired, winId, queryClient]);

  const live = win && !expired ? win : null;
  const mode: Mode = live ? live.kind : "manual";
  return { query, window: live, left, mode };
}

/** Re-renders every second while `active`; returns Date.now(). */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/** 3725 -> "1:02:05", 125 -> "2:05". */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** 9000 -> "2h 30m", 2400 -> "40m", 20 -> "<1m". */
export function timeLeft(seconds: number): string {
  if (seconds < 60) return "<1m";
  const m = Math.ceil(seconds / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return m % 60 === 0 ? `${h}h` : `${h}h ${m % 60}m`;
}

/** "github, slack"; an empty scope covers every server. */
export function scopeLabel(
  servers: AutoApproveState["servers"] | { slug: string }[],
): string {
  const slugs = servers.map((s) => (typeof s === "string" ? s : s.slug));
  return slugs.length === 0 ? "All servers" : slugs.join(", ");
}

/** The last 50 decided requests and batches (shared with the Inbox "Recent" tab). */
export function useRecentRequests(enabled = true) {
  return useQuery({
    queryKey: ["requests", "recent"],
    queryFn: () => api<ApprovalList>("/requests?status=recent&limit=50"),
    enabled,
  });
}

/** Server slugs ordered by last use, newest first, from recent approvals and auto-approved calls. */
export function recentServers(
  list: ApprovalList | undefined,
  state: AutoApproveState | undefined,
): string[] {
  const seen: Array<[string, number]> = [];
  const add = (slug: string, at: string) => {
    if (slug) seen.push([slug, new Date(at).getTime()]);
  };
  for (const r of list?.requests ?? []) add(r.slug, r.created_at);
  for (const b of list?.batches ?? [])
    for (const i of b.items) add(splitOperation(i.operation)[0], b.created_at);
  for (const c of state?.recent ?? []) add(c.slug, c.created_at);
  const last = new Map<string, number>();
  for (const [slug, at] of seen)
    last.set(slug, Math.max(last.get(slug) ?? 0, at));
  return [...last].sort((a, b) => b[1] - a[1]).map(([slug]) => slug);
}
