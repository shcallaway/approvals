import type {
  ApprovalBatch,
  ApprovalRequest,
} from "@shcallaway/approvals-protocol";

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

export function relative(iso: string | null | undefined): string {
  if (!iso) return "";
  const diff = new Date(iso).getTime() - Date.now();
  for (const [unit, ms] of UNITS)
    if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
  return diff >= 0 ? "in under a minute" : "just now";
}

export function absolute(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

type Status = ApprovalRequest["status"] | ApprovalBatch["status"];
type BadgeLook =
  | { tone: "warning" | "info" | "success" | "danger" | "neutral" }
  | { variant: "outline" };

const STATUS: Record<Status, [string, BadgeLook]> = {
  pending: ["Pending", { tone: "warning" }],
  approved: ["Approved", { tone: "info" }],
  executing: ["Running", { tone: "info" }],
  running: ["Running", { tone: "info" }],
  done: ["Done", { tone: "success" }],
  partial: ["Partly done", { tone: "warning" }],
  failed: ["Failed", { tone: "danger" }],
  denied: ["Denied", { tone: "neutral" }],
  expired: ["Expired", { tone: "neutral" }],
  skipped: ["Skipped", { tone: "neutral" }],
  shadow: ["Shadow", { variant: "outline" }],
};

/** Label and `Badge` props (tone, or the outline variant) for a request or batch status. */
export function statusBadge(status: Status): [string, BadgeLook] {
  return STATUS[status] ?? [status, { tone: "neutral" }];
}

/** "obsidian:vault_write_note" -> ["obsidian", "vault_write_note"] */
export function splitOperation(op: string): [string, string] {
  const i = op.indexOf(":");
  return i < 0 ? ["", op] : [op.slice(0, i), op.slice(i + 1)];
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
