import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
  Button,
  DataList,
  DataListItem,
  FieldError,
  ListRow,
  ListRowContent,
  ListRowDescription,
  ListRowMeta,
  ListRowTitle,
  SectionHeader,
  StatusDot,
  TextLink,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { AutoApproveState, AutoApproveWindow } from "../gen/api";
import { api, errorMessage } from "../lib/api";
import {
  AUTO_APPROVE_KEY,
  countdown,
  MODE_TITLES,
  scopeLabel,
  timeLeft,
  useLiveMode,
  useNow,
} from "../lib/autoApprove";
import { plural, relative, splitOperation } from "../lib/format";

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

/** Inbox header: the mode in force; opens the page where it changes. */
export function ModeIndicator() {
  const { query, window, left, mode } = useLiveMode();
  if (!query.data) return null;
  return (
    <TextLink asChild muted>
      <Link to="/auto-approve">
        <StatusDot tone={window ? "info" : "neutral"} className="tabular-nums">
          {MODE_TITLES[mode]}
          {window && (left === null ? ", on" : `, ${timeLeft(left)} left`)}
        </StatusDot>
      </Link>
    </TextLink>
  );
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

/** Persistent while a window runs: scope, countdown, one-tap turn off, and what it ran. */
export function AutoApproveActive({
  window,
  recent,
  recentBatches,
}: {
  window: AutoApproveWindow;
  recent: AutoApproveState["recent"];
  recentBatches: AutoApproveState["recent_batches"];
}) {
  const { turnOff, busy, error } = useTurnOff(window.id);
  const ranCalls = recent.filter((c) => c.window_id === window.id);
  const ranBatches = recentBatches.filter((b) => b.window_id === window.id);
  const ranCount = ranCalls.length + ranBatches.length;

  return (
    <div className="grid gap-3 pb-3">
      <Alert
        variant={window.kind === "ai" ? "info" : "warning"}
        announce={false}
      >
        <LiveWindowStatus window={window} />
        <AlertActions>
          <Button
            variant="outline"
            size="sm"
            loading={busy}
            disabled={busy}
            onClick={() => void turnOff()}
          >
            Turn off
          </Button>
        </AlertActions>
      </Alert>
      {error && <FieldError>{error}</FieldError>}
      {ranCount > 0 && (
        <>
          <SectionHeader title={`Ran on their own · ${ranCount}`} />
          <DataList>
            {ranBatches.map((b) => (
              <DataListItem key={b.id}>
                <ListRow className="py-2.5">
                  <ListRowContent>
                    <ListRowTitle>
                      <Link
                        to={`/b/${b.id}`}
                        className="min-w-0 truncate font-medium"
                      >
                        {b.title}
                      </Link>
                    </ListRowTitle>
                    <ListRowDescription>
                      {plural(b.items.length, "item")}, each reviewed
                    </ListRowDescription>
                    <ListRowMeta>
                      {b.requested_by} · {relative(b.created_at)}
                    </ListRowMeta>
                  </ListRowContent>
                </ListRow>
              </DataListItem>
            ))}
            {ranCalls.map((c) => (
              <DataListItem key={c.id}>
                <ListRow className="py-2.5">
                  <ListRowContent>
                    <ListRowTitle>
                      <span className="min-w-0 truncate font-medium">
                        {splitOperation(c.operation)[1]}
                      </span>
                    </ListRowTitle>
                    {c.judge_reason && (
                      <ListRowDescription>{c.judge_reason}</ListRowDescription>
                    )}
                    <ListRowMeta>
                      {c.slug} · {c.requested_by} · {relative(c.created_at)}
                    </ListRowMeta>
                  </ListRowContent>
                </ListRow>
              </DataListItem>
            ))}
          </DataList>
        </>
      )}
    </div>
  );
}
