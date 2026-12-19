import {
  ActionMessage,
  Alert,
  AlertActions,
  AlertDescription,
  AppPage,
  Badge,
  Button,
  DataList,
  DataListItem,
  DecisionQueue,
  EmptyState,
  ListRow,
  ListRowContent,
  ListRowMeta,
  ListRowTitle,
  ListRowTrailing,
  PageSection,
  PageStack,
  SectionHeader,
  StatusLine,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  TextLink,
  type QueueItem,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { usePending } from "../App";
import { useTurnOff } from "../components/AutoApprove";
import type {
  ApprovalBatch,
  ApprovalList,
  ApprovalRequest,
  BulkDecisionResult,
} from "@shcallaway/approvals-protocol";
import { api } from "../lib/api";
import {
  countdown,
  MODE_TITLES,
  useLiveMode,
  useNow,
  useRecentRequests,
} from "../lib/autoApprove";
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
const AUTO_RAN_PREVIEW_LIMIT = 3;

/** "3 approved, 1 already expired": what a decision did, item by item. */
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

function titleOf(item: Item) {
  return item.kind === "batch" ? item.title : splitOperation(item.operation)[1];
}

function sourceOf(item: Item) {
  return item.kind === "batch"
    ? plural(item.item_count, "item")
    : splitOperation(item.operation)[0];
}

/** The mode the queue is in: one line, with the one action that changes it. */
function QueueStatus() {
  const { query, window, mode } = useLiveMode();
  const passkeys = usePasskeys();
  const { turnOff, busy, error } = useTurnOff(window?.id);
  const now = useNow(window?.expires_at != null);
  if (!query.data) return null;
  const enforcement = passkeys.data?.mode;
  if (enforcement === "shadow" || enforcement === "off") {
    return (
      <StatusLine tone="warning">
        {enforcement === "shadow"
          ? "Shadow mode: gated calls are recorded and run normally"
          : "Approvals are off: policies aren't evaluated"}
      </StatusLine>
    );
  }
  if (!window) {
    return (
      <StatusLine
        action={
          <TextLink asChild muted>
            <Link to="/auto-approve">Change</Link>
          </TextLink>
        }
      >
        {MODE_TITLES[mode]}: every gated call waits for you
      </StatusLine>
    );
  }
  const left =
    window.expires_at === null
      ? null
      : Math.ceil((Date.parse(window.expires_at) - now) / 1000);
  return (
    <div className="grid gap-1">
      <StatusLine
        tone="info"
        action={
          <Button
            variant="link"
            size="sm"
            className="h-auto min-h-0 p-0"
            loading={busy}
            onClick={() => void turnOff()}
          >
            Turn off
          </Button>
        }
      >
        {MODE_TITLES[window.kind]} on
        {left !== null && (
          <>
            {" "}
            · <span className="tabular-nums">{countdown(left)}</span> left
          </>
        )}
      </StatusLine>
      <ActionMessage tone="error">{error}</ActionMessage>
    </div>
  );
}

/** Needs attention and names the fix: enforcement waits for a first passkey. */
function FirstPasskeyNotice() {
  const q = usePasskeys();
  if (!q.data || q.data.mode === "enforce") return null;
  if (q.data.configured_mode !== "enforce") return null;
  return (
    <Alert variant="warning" announce={false}>
      <AlertDescription>
        Enforcement is on but waits for your first passkey.
      </AlertDescription>
      <AlertActions>
        <Button asChild size="sm" variant="outline">
          <Link to="/passkeys">Add a passkey</Link>
        </Button>
      </AlertActions>
    </Alert>
  );
}

function RanOnTheirOwn() {
  const { query, window } = useLiveMode();
  if (!window || !query.data) return null;
  const ran = [
    ...query.data.recent_batches
      .filter((b) => b.window_id === window.id)
      .map((row) => ({
        key: `batch:${row.id}`,
        title: (
          <Link to={`/b/${row.id}`} className="min-w-0 truncate font-medium">
            {row.title}
          </Link>
        ),
        meta: `${plural(row.items.length, "item")}, each reviewed`,
        at: row.created_at,
      })),
    ...query.data.recent
      .filter((c) => c.window_id === window.id)
      .map((row) => ({
        key: `call:${row.id}`,
        title: (
          <span className="min-w-0 truncate font-medium">
            {splitOperation(row.operation)[1]}
          </span>
        ),
        meta: row.judge_reason ?? `${row.slug} · ${row.requested_by}`,
        at: row.created_at,
      })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  if (ran.length === 0) return null;
  return (
    <PageSection>
      <SectionHeader
        title={`Ran on their own · ${ran.length}`}
        actions={
          <TextLink asChild muted>
            <Link to="?view=recent">See all</Link>
          </TextLink>
        }
      />
      <DataList>
        {ran.slice(0, AUTO_RAN_PREVIEW_LIMIT).map((row) => (
          <DataListItem key={row.key}>
            <ListRow>
              <ListRowContent>
                <ListRowTitle>{row.title}</ListRowTitle>
                <ListRowMeta className="truncate">{row.meta}</ListRowMeta>
              </ListRowContent>
              <ListRowTrailing>{relative(row.at)}</ListRowTrailing>
            </ListRow>
          </DataListItem>
        ))}
      </DataList>
    </PageSection>
  );
}

function History({ items }: { items: Item[] }) {
  if (items.length === 0) return <EmptyState>No history.</EmptyState>;
  return (
    <DataList>
      {items.map((item) => {
        const [text, look] = statusBadge(item.status);
        return (
          <DataListItem key={item.id}>
            <ListRow asChild>
              <Link
                to={item.kind === "batch" ? `/b/${item.id}` : `/r/${item.id}`}
              >
                <ListRowContent>
                  <ListRowTitle>
                    <span className="min-w-0 truncate font-medium">
                      {titleOf(item)}
                    </span>
                  </ListRowTitle>
                  <ListRowMeta className="truncate">
                    {sourceOf(item)} · {item.requested_by} ·{" "}
                    {relative(item.decided_at ?? item.created_at)}
                  </ListRowMeta>
                </ListRowContent>
                <ListRowTrailing>
                  <Badge {...look}>{text}</Badge>
                </ListRowTrailing>
              </Link>
            </ListRow>
          </DataListItem>
        );
      })}
    </DataList>
  );
}

export function Inbox() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "recent" ? "recent" : "pending";
  const pending = usePending();
  const recent = useRecentRequests(view === "recent");
  const passkeys = usePasskeys();
  const q = view === "pending" ? pending : recent;
  const items = rows(q.data);
  const noPasskey =
    passkeys.data !== undefined && passkeys.data.passkeys.length === 0;

  const queue: QueueItem[] = items.map((item) => ({
    id: item.id,
    title: titleOf(item),
    badges: (
      <>
        {item.kind === "batch" && (
          <Badge size="sm" tone="neutral">
            Batch
          </Badge>
        )}
        {item.passkey_required && (
          <Badge size="sm" tone="info">
            Passkey
          </Badge>
        )}
      </>
    ),
    meta: `${sourceOf(item)} · ${item.requested_by} · expires ${relative(item.expires_at)}`,
    href: item.kind === "batch" ? `/b/${item.id}` : `/r/${item.id}`,
    blockedReason:
      item.passkey_required && noPasskey ? (
        <>
          Needs a passkey ·{" "}
          <TextLink asChild>
            <Link to="/passkeys">Add one</Link>
          </TextLink>
        </>
      ) : undefined,
  }));

  async function decide(decision: string, ids: string[]) {
    const verdict = decision === "approve" ? "approved" : "denied";
    const chosen = items.filter((i) => ids.includes(i.id));
    const bulk = chosen.map((i) => ({ kind: i.kind, id: i.id }));
    try {
      // One passkey prompt for the whole selection, only when something needs it.
      const assertion =
        verdict === "approved" && chosen.some((i) => i.passkey_required)
          ? await assertFor("/decisions/options", {
              decision: verdict,
              items: bulk,
            })
          : undefined;
      const result = await api<BulkDecisionResult>("/decisions", {
        method: "POST",
        body: { decision: verdict, items: bulk, assertion },
      });
      // A clean single decision needs no message: the row leaves the queue.
      return result.decided === bulk.length && bulk.length === 1
        ? undefined
        : outcomeText(result);
    } finally {
      await queryClient.invalidateQueries({ queryKey: ["requests"] });
    }
  }

  return (
    <Tabs
      asChild
      value={view}
      onValueChange={(v) =>
        setParams(v === "recent" ? { view: "recent" } : {}, { replace: true })
      }
    >
      <AppPage
        title="Approvals"
        status={q.isPending ? "loading" : q.isError ? "error" : "ready"}
        error={q.isError ? "Approvals couldn’t be loaded." : undefined}
        onRetry={() => void q.refetch()}
        tabs={
          q.isSuccess ? (
            <TabsList aria-label="Approval history">
              <TabsTrigger value="pending">Pending</TabsTrigger>
              <TabsTrigger value="recent">Recent</TabsTrigger>
            </TabsList>
          ) : undefined
        }
      >
        <TabsContent value="pending" className="mt-0">
          <PageStack rhythm="compact">
            <FirstPasskeyNotice />
            <PageSection>
              <DecisionQueue
                label="Waiting for you"
                status={<QueueStatus />}
                items={queue}
                decisions={[
                  { id: "deny", label: "Deny" },
                  { id: "approve", label: "Approve", primary: true },
                ]}
                onDecide={decide}
                maxSelection={BULK_CAP}
                linkAs={Link}
                empty={<EmptyState>Nothing waiting for you.</EmptyState>}
              />
            </PageSection>
            <RanOnTheirOwn />
          </PageStack>
        </TabsContent>
        <TabsContent value="recent" className="mt-0">
          <PageSection>
            <History items={items} />
          </PageSection>
        </TabsContent>
      </AppPage>
    </Tabs>
  );
}
