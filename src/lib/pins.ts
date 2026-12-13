import { useQuery } from "@tanstack/react-query";
import type { PinsList, PinsServerDetail } from "../gen/api";
import { api } from "./api";

export const PINS_KEY = ["pins"] as const;
export const pinServerKey = (slug: string) => ["pins", slug] as const;

export type PinTool = PinsServerDetail["tools"][number];

export function usePins() {
  return useQuery({
    queryKey: PINS_KEY,
    queryFn: () => api<PinsList>("/pins"),
  });
}

export function usePinServer(slug: string) {
  return useQuery({
    queryKey: pinServerKey(slug),
    queryFn: () => api<PinsServerDetail>(`/pins/${encodeURIComponent(slug)}`),
  });
}

/** Same matching as the gateway's pinned list: `*` is any run of characters. */
export function globMatches(glob: string, tool: string): boolean {
  const escaped = glob.replace(/[.+?^${}()|[\]\\/]/g, "\\$&");
  return new RegExp(`^${escaped.replace(/\*/g, ".*")}$`).test(tool);
}

/** Pinned tools first, then A to Z. */
export function pinnedFirst(a: PinTool, b: PinTool): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return a.name.localeCompare(b.name);
}
