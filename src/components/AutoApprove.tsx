import { AlertDescription, AlertTitle } from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { AutoApproveState, AutoApproveWindow } from "../gen/api";
import { api, errorMessage } from "../lib/api";
import {
  AUTO_APPROVE_KEY,
  countdown,
  MODE_TITLES,
  scopeLabel,
  useNow,
} from "../lib/autoApprove";
import { plural } from "../lib/format";

/** Turns a running window off; the Inbox banner and the Auto-approve screen share it. */
export function useTurnOff(windowId: string | undefined) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{
    id: string;
    message: string;
  } | null>(null);

  async function turnOff() {
    if (!windowId || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await api(`/auto-approve/${windowId}/revoke`, { method: "POST" });
      await queryClient.cancelQueries({ queryKey: AUTO_APPROVE_KEY });
      queryClient.setQueryData<AutoApproveState>(AUTO_APPROVE_KEY, (state) =>
        state?.window?.id === windowId ? { ...state, window: null } : state,
      );
      void queryClient.invalidateQueries({ queryKey: AUTO_APPROVE_KEY });
    } catch (err) {
      setFailure({ id: windowId, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return {
    turnOff,
    busy,
    error: failure && failure.id === windowId ? failure.message : null,
  };
}

/** Shared status for the mode page and Inbox. Open-ended windows don't tick. */
export function LiveWindowStatus({ window }: { window: AutoApproveWindow }) {
  const { expires_at: expiry } = window;
  const now = useNow(expiry !== null);
  const expiresAt = expiry === null ? null : new Date(expiry);
  const left =
    expiresAt === null ? null : Math.ceil((expiresAt.getTime() - now) / 1000);
  const nextDay = expiresAt?.toDateString() !== new Date(now).toDateString();
  const label =
    expiresAt &&
    new Intl.DateTimeFormat(undefined, {
      ...(nextDay ? { weekday: "short" } : {}),
      hour: "numeric",
      minute: "2-digit",
    }).format(expiresAt);

  return (
    <>
      <AlertTitle>
        {MODE_TITLES[window.kind]} is on until{" "}
        {expiry === null ? (
          "you turn it off"
        ) : (
          <time dateTime={expiry}>{label}</time>
        )}
      </AlertTitle>
      <AlertDescription>
        {scopeLabel(window.servers)} ·{" "}
        {left !== null && (
          <>
            <span className="tabular-nums">{countdown(left)}</span> left ·{" "}
          </>
        )}
        {plural(window.calls, "call")} ran
        {window.kind === "ai" && window.held > 0 && (
          <> · {window.held} held for you</>
        )}
      </AlertDescription>
    </>
  );
}

