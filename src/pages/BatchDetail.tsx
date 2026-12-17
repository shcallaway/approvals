import {
  ActionBar,
  ActionMessage,
  AppPage,
  Badge,
  Button,
  Checkbox,
  Code,
  DataList,
  DataListItem,
  Facts,
  PageSection,
  SectionHeader,
  StatusLine,
  TextLink,
  useAction,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ArgsPreview } from "../components/ArgsPreview";
import { usePasskeyGate } from "../components/PasskeyNotice";
import type {
  ApprovalBatch,
  ApprovalBatchItem,
  DecisionResult,
} from "@shcallaway/approvals-protocol";
import { ApiError, api } from "../lib/api";
import { absolute, plural, relative, statusBadge } from "../lib/format";
import { assertFor } from "../lib/passkey";

const selectable = (b: ApprovalBatch, i: ApprovalBatchItem) =>
  b.status === "pending" && i.gated && i.request_id !== null;

function Item({
  batch,
  item,
  checked,
  onChecked,
}: {
  batch: ApprovalBatch;
  item: ApprovalBatchItem;
  checked: boolean;
  onChecked(v: boolean): void;
}) {
  const canSelect = selectable(batch, item);
  const id = `item-${item.index}`;
  const [itemText, itemLook] = statusBadge(item.status);
  return (
    <DataListItem className="px-3 py-3">
      <div className="flex items-start gap-3">
        {canSelect ? (
          <Checkbox
            id={id}
            checked={checked}
            onCheckedChange={(v) => onChecked(v === true)}
            className="mt-0.5 shrink-0"
            aria-label={`Approve item ${item.index}`}
          />
        ) : (
          <span className="mt-0.5 w-4 shrink-0 text-center text-xs text-muted-foreground tabular-nums">
            {item.index}
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <label
            htmlFor={canSelect ? id : undefined}
            className="flex flex-wrap items-center gap-2"
          >
            <span className="min-w-0 break-all font-medium">
              {item.operation}
            </span>
            {item.judge?.verdict === "escalate" && (
              <Badge size="sm" tone="warning">
                AI flagged
              </Badge>
            )}
            {item.gated ? (
              item.strength === "strong" && (
                <Badge size="sm" tone="info">
                  Passkey
                </Badge>
              )
            ) : (
              <Badge size="sm" tone="neutral">
                No approval needed
              </Badge>
            )}
          </label>
          {item.note && <p className="text-sm">{item.note}</p>}
          {item.judge?.verdict === "escalate" && (
            <p className="text-sm text-status-warning">
              AI review: {item.judge.reason}
            </p>
          )}
          {item.judge?.verdict === "approve" && batch.status !== "pending" && (
            <p className="text-xs text-muted-foreground">
              AI review: {item.judge.reason}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {item.gated ? item.rule_label : "Runs with the batch"}
            {item.ran_at ? ` · ran ${relative(item.ran_at)}` : ""}
            {item.is_error && item.status !== "skipped"
              ? " · returned an error"
              : ""}
          </p>
          <ArgsPreview value={item.args_preview} />
          <p className="text-xs text-muted-foreground">
            Args hash <Code className="break-all">{item.args_hash}</Code>
          </p>
        </div>
        {batch.status !== "pending" && (
          <Badge {...itemLook} className="shrink-0">
            {itemText}
          </Badge>
        )}
      </div>
    </DataListItem>
  );
}

export function BatchDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const q = useQuery({
    queryKey: ["batch", id],
    queryFn: () => api<ApprovalBatch>(`/batches/${encodeURIComponent(id)}`),
    refetchInterval: (query) =>
      query.state.data?.status === "running" ? 3_000 : false,
  });
  const batch = q.data;

  // Everything gated starts selected; he unticks what he doesn't want.
  useEffect(() => {
    if (batch && selected === null)
      setSelected(
        new Set(
          batch.items
            .filter((i) => selectable(batch, i))
            .map((i) => i.request_id as string),
        ),
      );
  }, [batch, selected]);

  const picked = selected ?? new Set<string>();
  const needsPasskey = Boolean(
    batch?.items.some(
      (i) =>
        i.request_id && picked.has(i.request_id) && i.strength === "strong",
    ),
  );
  const gate = usePasskeyGate(needsPasskey);
  // `decide` is hoisted; it runs only on click. A dismissed prompt shows nothing.
  const approve = useAction(() => decide("approved"));
  const deny = useAction(() => decide("denied"));

  const breadcrumbs = [{ label: "Approvals", href: "/" }, { label: "Batch" }];
  if (q.isPending || q.isError || !batch) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <AppPage
        title="Batch"
        breadcrumbs={breadcrumbs}
        linkAs={Link}
        status={q.isPending ? "loading" : "error"}
        error={
          missing
            ? "This batch doesn't exist."
            : "The batch couldn’t be loaded."
        }
        onRetry={missing ? undefined : () => void q.refetch()}
      />
    );
  }

  const pending = batch.status === "pending";
  const canWeb = batch.methods.includes("web");

  async function decide(decision: "approved" | "denied") {
    try {
      const path = `/batches/${encodeURIComponent(id)}`;
      const itemIds = [...picked];
      const assertion =
        decision === "approved" && needsPasskey
          ? await assertFor(`${path}/options`, { itemIds })
          : undefined;
      await api<DecisionResult>(`${path}/decision`, {
        method: "POST",
        body:
          decision === "approved"
            ? { decision, itemIds, assertion }
            : { decision },
      });
    } finally {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["batch", id] }),
        queryClient.invalidateQueries({ queryKey: ["requests"] }),
      ]);
    }
  }

  const toggle = (rid: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(rid);
    else next.delete(rid);
    setSelected(next);
  };

  const [statusText, statusLook] = statusBadge(batch.status);
  const busy = approve.busy || deny.busy;
  const error = approve.error ?? deny.error;
  return (
    <AppPage
      breadcrumbs={breadcrumbs}
      linkAs={Link}
      title={batch.title}
      meta={<Badge {...statusLook}>{statusText}</Badge>}
    >
      <PageSection>
        <Facts
          items={[
            {
              label: "Requested by",
              value: batch.client
                ? `${batch.requested_by} (${batch.client})`
                : batch.requested_by,
            },
            { label: "Requested", value: absolute(batch.created_at) },
            pending
              ? { label: "Expires", value: relative(batch.expires_at) }
              : null,
            batch.decided_at
              ? {
                  label: "Decided",
                  value: `${absolute(batch.decided_at)}${batch.decision_via ? ` via ${batch.decision_via}` : ""}`,
                }
              : null,
          ].filter((item) => item !== null)}
        />
      </PageSection>
      <PageSection>
        <SectionHeader
          title={`${plural(batch.item_count, "item")}${
            pending ? ` · ${picked.size} of ${batch.gated_count} selected` : ""
          }`}
        />
        {pending && batch.judge_flagged > 0 && (
          <StatusLine tone="warning">
            AI review flagged {batch.judge_flagged} of {batch.gated_count}, so
            the batch waits for you
          </StatusLine>
        )}
        <DataList>
          {batch.items.map((item) => (
            <Item
              key={item.index}
              batch={batch}
              item={item}
              checked={item.request_id ? picked.has(item.request_id) : false}
              onChecked={(v) => item.request_id && toggle(item.request_id, v)}
            />
          ))}
        </DataList>
        {pending && canWeb && (
          <ActionBar pinned>
            {gate.blocked && (
              <span className="text-xs text-muted-foreground">
                Needs a passkey ·{" "}
                <TextLink asChild>
                  <Link to="/passkeys">Add one</Link>
                </TextLink>
              </span>
            )}
            <Button
              variant="outline"
              loading={deny.busy}
              disabled={busy}
              onClick={() => void deny.run()}
            >
              Deny all
            </Button>
            <Button
              loading={approve.busy}
              disabled={busy || picked.size === 0 || gate.blocked}
              onClick={() => void approve.run()}
            >
              Approve {picked.size}
            </Button>
          </ActionBar>
        )}
        <ActionMessage tone="error">{error}</ActionMessage>
        {pending && !canWeb && (
          <StatusLine>
            Its policy allows deciding it only outside this app
          </StatusLine>
        )}
      </PageSection>
    </AppPage>
  );
}
