import {
  ActionBar,
  ActionMessage,
  AppPage,
  Badge,
  Button,
  Code,
  Facts,
  PageSection,
  StatusLine,
  TextLink,
  useAction,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArgsPreview } from "../components/ArgsPreview";
import { usePasskeyGate } from "../components/PasskeyNotice";
import type {
  ApprovalRequest,
  DecisionResult,
} from "@shcallaway/approvals-protocol";
import { ApiError, api } from "../lib/api";
import { absolute, relative, splitOperation, statusBadge } from "../lib/format";
import { assertFor } from "../lib/passkey";

export function RequestDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["request", id],
    queryFn: () => api<ApprovalRequest>(`/requests/${encodeURIComponent(id)}`),
    refetchInterval: (query) =>
      query.state.data?.status === "approved" ||
      query.state.data?.status === "executing"
        ? 3_000
        : false,
  });

  const gate = usePasskeyGate(q.data?.passkey_required === true);
  // A dismissed passkey prompt is not an error: useAction shows nothing for it.
  // `decide` is hoisted; it runs only on click, after `r` is set.
  const approve = useAction(() => decide("approved"));
  const deny = useAction(() => decide("denied"));

  const breadcrumbs = [{ label: "Approvals", href: "/" }, { label: "Request" }];
  if (q.isPending || q.isError) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <AppPage
        title="Request"
        breadcrumbs={breadcrumbs}
        linkAs={Link}
        status={q.isPending ? "loading" : "error"}
        error={
          missing
            ? "This request doesn't exist."
            : "The request couldn’t be loaded."
        }
        onRetry={missing ? undefined : () => void q.refetch()}
      />
    );
  }
  const r = q.data;
  if (r.batch_id) return <Navigate to={`/b/${r.batch_id}`} replace />;
  const [server, op] = splitOperation(r.operation);
  const pending = r.status === "pending";
  const canWeb = r.methods.includes("web");

  async function decide(decision: "approved" | "denied") {
    try {
      const path = `/requests/${encodeURIComponent(id)}`;
      const assertion =
        decision === "approved" && r.passkey_required
          ? await assertFor(`${path}/options`)
          : undefined;
      await api<DecisionResult>(`${path}/decision`, {
        method: "POST",
        body: { decision, assertion },
      });
    } finally {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["request", id] }),
        queryClient.invalidateQueries({ queryKey: ["requests"] }),
      ]);
    }
  }

  const [statusText, statusLook] = statusBadge(r.status);

  const busy = approve.busy || deny.busy;
  const error = approve.error ?? deny.error;

  return (
    <AppPage
      breadcrumbs={breadcrumbs}
      linkAs={Link}
      title={<span className="break-all">{op}</span>}
      meta={<Badge {...statusLook}>{statusText}</Badge>}
    >
      <PageSection>
        <Facts
          items={[
            { label: "Server", value: server },
            { label: "Rule", value: r.rule_label },
            pending && r.judge_reason
              ? { label: "AI review", value: r.judge_reason }
              : null,
            {
              label: "Requested by",
              value: r.client
                ? `${r.requested_by} (${r.client})`
                : r.requested_by,
            },
            { label: "Requested", value: absolute(r.created_at) },
            pending
              ? { label: "Expires", value: relative(r.expires_at) }
              : null,
            {
              label: "Approval",
              value: r.passkey_required ? "Passkey" : "Tap",
            },
            r.decided_at
              ? {
                  label: "Decided",
                  value: `${absolute(r.decided_at)}${r.decision_via ? ` via ${r.decision_via}` : ""}`,
                }
              : null,
            r.read_only !== null
              ? { label: "Read only", value: r.read_only ? "Yes" : "No" }
              : null,
            {
              label: "Args hash",
              value: <Code className="break-all">{r.args_hash}</Code>,
            },
          ].filter((item) => item !== null)}
        />
        <ArgsPreview value={r.args_preview} />
      </PageSection>
      {pending && canWeb && (
        <PageSection>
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
              Deny
            </Button>
            <Button
              loading={approve.busy}
              disabled={busy || gate.blocked}
              onClick={() => void approve.run()}
            >
              Approve
            </Button>
          </ActionBar>
          <ActionMessage tone="error">{error}</ActionMessage>
        </PageSection>
      )}
      {pending && !canWeb && (
        <StatusLine>
          Its policy allows deciding it only outside this app
        </StatusLine>
      )}
    </AppPage>
  );
}
