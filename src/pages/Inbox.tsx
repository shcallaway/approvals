import {
  Alert,
  AlertDescription,
  AppPage,
  Badge,
  Checkbox,
  DataList,
  DataListItem,
  EmptyState,
  FieldError,
  ListRow,
  ListRowContent,
  ListRowMeta,
  ListRowTitle,
  PageSection,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { usePending } from "../App";
import { AutoApproveActive, ModeIndicator } from "../components/AutoApprove";
import { DecisionBar } from "../components/DecisionBar";
import { PasskeyNotice, usePasskeyGate } from "../components/PasskeyNotice";
import type {
  ApprovalBatch,
  ApprovalList,
  ApprovalRequest,
  BulkDecisionResult,
} from "@shcallaway/approvals-protocol";
import { api, errorMessage } from "../lib/api";
import { useLiveMode, useRecentRequests } from "../lib/autoApprove";
import { plural, relative, splitOperation, statusBadge } from "../lib/format";
import { usePasskeys } from "../lib/passkeys";
import { assertFor } from "../lib/passkey";

type Item = ApprovalRequest | ApprovalBatch;

function rows(list: ApprovalList | undefined): Item[] {
  if (!list) return [];
  const items: Item[] = [
    ...list.batches,
    ...list.requests.filter((r) => !r.batch_id),
  ];
  return items.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Most items one bulk decision may carry (gateway cap). */
const BULK_CAP = 100;

/** "3 approved, 1 already expired": what a bulk decision did, item by item. */
function outcomeText(r: BulkDecisionResult): string {
  const done = r.decision === "approved" ? "approved" : "denied";
  const parts = [
    r.decided > 0 ? `${r.decided} ${done}` : null,
    r.already_decided > 0 ? `${r.already_decided} already decided` : null,
    r.expired > 0 ? `${r.expired} expired` : null,
    r.failed > 0 ? `${r.failed} couldn't be ${done}` : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(", ") : "Nothing to decide.";
}

function Row({
  item,
  pending,
  checked,
  disabled,
  onChecked,
}: {
  item: Item;
  pending: boolean;
  checked?: boolean;
  disabled?: boolean;
  onChecked?(v: boolean): void;
}) {
  const isBatch = item.kind === "batch";
  const [statusText, statusLook] = statusBadge(item.status);
  const [server, op] = isBatch ? ["", ""] : splitOperation(item.operation);
  const title = isBatch ? item.title : op;
  const meta = isBatch
    ? `${plural(item.gated_count, "approval")} · ${plural(item.item_count, "item")}`
    : server;
  const when = pending
    ? `expires ${relative(item.expires_at)}`
    : relative(item.decided_at ?? item.created_at);
  const selectable = pending && onChecked !== undefined;
  return (
    <DataListItem className="flex items-center">
      {selectable && (
        <Checkbox
          checked={checked === true}
          disabled={disabled}
          onCheckedChange={(v) => onChecked(v === true)}
          className="mx-3 shrink-0"
          aria-label={`Select ${title}`}
        />
      )}
      <Link
        to={isBatch ? `/b/${item.id}` : `/r/${item.id}`}
        className="block min-w-0 flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ListRow active={selectable && checked === true} className="py-2.5">
          <ListRowContent>
            <ListRowTitle>
              <span className="min-w-0 truncate font-medium">{title}</span>
              {isBatch && (
                <Badge size="sm" tone="neutral">
                  Batch
                </Badge>
              )}
              {pending && item.passkey_required && (
                <Badge size="sm" tone="info">
                  Passkey
                </Badge>
              )}
            </ListRowTitle>
            <ListRowMeta>
              {meta} · {item.requested_by} · {when}
            </ListRowMeta>
          </ListRowContent>
          {!pending && (
            <Badge {...statusLook} className="shrink-0">
              {statusText}
            </Badge>
          )}
        </ListRow>
      </Link>
    </DataListItem>
  );
}

function ModeNotice() {
  const q = usePasskeys();
  if (!q.data || q.data.mode === "enforce") return null;
  const waiting =
    q.data.configured_mode === "enforce"
      ? "Enforcement is on but waits for your first passkey."
      : q.data.mode === "shadow"
        ? "Gated calls are recorded and run normally."
        : "Policies aren't evaluated.";
  return (
    <Alert variant="warning" announce={false}>
      <AlertDescription>
        {q.data.mode === "shadow" ? "Shadow mode. " : "Approvals are off. "}
        {waiting}
      </AlertDescription>
    </Alert>
  );
}

export function Inbox() {
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{
    text: string;
    clean: boolean;
  } | null>(null);
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "recent" ? "recent" : "pending";
  const pending = usePending();
  const { query: autoApprove, window: activeWindow } = useLiveMode();
  const recent = useRecentRequests(view === "recent");
  const q = view === "pending" ? pending : recent;
  const items = rows(q.data);
  // The selection is whatever is still rendered and ticked, so a bulk
  // decision can never carry an item that isn't in the list.
  const selected =
    view === "pending" ? items.filter((i) => picked.has(i.id)) : [];
  const needsPasskey = selected.some((i) => i.passkey_required);
  const gate = usePasskeyGate(needsPasskey);
  const selectable = items.slice(0, BULK_CAP);
  const allPicked =
    selectable.length > 0 && selectable.every((i) => picked.has(i.id));

  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
  };

  const toggleAll = (on: boolean) =>
    setPicked(on ? new Set(selectable.map((i) => i.id)) : new Set());

  async function decide(decision: "approved" | "denied") {
    setBusy(decision === "approved" ? "approve" : "deny");
    setError(null);
    setOutcome(null);
    try {
      const bulk = selected.map((i) => ({ kind: i.kind, id: i.id }));
      // One Face ID for the whole selection, only when something needs it.
      const assertion =
        decision === "approved" && needsPasskey
          ? await assertFor("/decisions/options", {
              decision,
              items: bulk,
            })
          : undefined;
      const result = await api<BulkDecisionResult>("/decisions", {
        method: "POST",
        body: { decision, items: bulk, assertion },
      });
      setOutcome({
        text: outcomeText(result),
        clean: result.decided === bulk.length,
      });
      setPicked(new Set());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
    }
  }

  return (
    <AppPage
      title="Approvals"
      actions={<ModeIndicator />}
      status={q.isPending ? "loading" : q.isError ? "error" : "ready"}
      error={q.isError ? "Approvals couldn’t be loaded." : undefined}
      onRetry={() => void q.refetch()}
      tabs={
        <Tabs
          value={view}
          onValueChange={(v) =>
            setParams(v === "recent" ? { view: "recent" } : {}, {
              replace: true,
            })
          }
        >
          <TabsList>
            <TabsTrigger value="pending">Pending</TabsTrigger>
            <TabsTrigger value="recent">Recent</TabsTrigger>
          </TabsList>
        </Tabs>
      }
    >
      <PageSection>
        {items.length === 0 ? (
          <EmptyState>
            {view === "pending" ? "Nothing waiting for you." : "No history."}
          </EmptyState>
        ) : (
          <>
            {view === "pending" && (
              <label className="flex items-center gap-3 px-3 py-1 text-sm text-muted-foreground">
                <Checkbox
                  checked={
                    allPicked
                      ? true
                      : selected.length > 0
                        ? "indeterminate"
                        : false
                  }
                  onCheckedChange={(v) => toggleAll(v === true)}
                  className="shrink-0"
                />
                {items.length > BULK_CAP
                  ? `Select first ${BULK_CAP} of ${items.length}`
                  : `Select all (${items.length})`}
              </label>
            )}
            <DataList>
              {items.map((item) => (
                <Row
                  key={item.id}
                  item={item}
                  pending={view === "pending"}
                  checked={picked.has(item.id)}
                  disabled={!picked.has(item.id) && picked.size >= BULK_CAP}
                  onChecked={(v) => toggle(item.id, v)}
                />
              ))}
            </DataList>
          </>
        )}
        {outcome && (
          <Alert variant={outcome.clean ? "success" : "warning"}>
            <AlertDescription>{outcome.text}</AlertDescription>
          </Alert>
        )}
        {view === "pending" && selected.length > 0 && (
          <>
            {gate.blocked && <PasskeyNotice />}
            <FieldError>{error}</FieldError>
            <DecisionBar
              approveLabel={`Approve ${selected.length}${needsPasskey ? " with passkey" : ""}`}
              denyLabel={`Deny ${selected.length}`}
              disabled={gate.blocked}
              busy={busy}
              onApprove={() => void decide("approved")}
              onDeny={() => void decide("denied")}
            />
          </>
        )}
        {(view !== "pending" || selected.length === 0) && (
          <FieldError>{error}</FieldError>
        )}
        <ModeNotice />
        {activeWindow && autoApprove.data && (
          <AutoApproveActive
            window={activeWindow}
            recent={autoApprove.data.recent}
            recentBatches={autoApprove.data.recent_batches}
            preview={view === "pending"}
          />
        )}
      </PageSection>
    </AppPage>
  );
}
