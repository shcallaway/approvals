import {
  Alert,
  AlertDescription,
  AppPage,
  Badge,
  Code,
  FieldError,
  PageSection,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArgsPreview } from "../components/ArgsPreview";
import { DecisionBar } from "../components/DecisionBar";
import { PasskeyNotice, usePasskeyGate } from "../components/PasskeyNotice";
import { Properties } from "../components/Properties";
import type {
  ApprovalRequest,
  DecisionResult,
} from "@shcallaway/approvals-protocol";
import { ApiError, api, errorMessage } from "../lib/api";
import { absolute, relative, splitOperation, statusBadge } from "../lib/format";
import { assertFor } from "../lib/passkey";

export function RequestDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);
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
    setBusy(decision === "approved" ? "approve" : "deny");
    setError(null);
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
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["request", id] }),
        queryClient.invalidateQueries({ queryKey: ["requests"] }),
      ]);
    }
  }

  const [statusText, statusLook] = statusBadge(r.status);

  return (
    <AppPage
      breadcrumbs={breadcrumbs}
      linkAs={Link}
      title={<span className="break-all">{op}</span>}
      actions={
        <Badge {...statusLook} className="shrink-0">
          {statusText}
        </Badge>
      }
    >
      <PageSection>
        <Properties
          rows={[
            ["Server", server],
            ["Rule", r.rule_label],
            pending && r.judge_reason && ["AI review", r.judge_reason],
            [
              "Requested by",
              r.client ? `${r.requested_by} (${r.client})` : r.requested_by,
            ],
            ["Requested", absolute(r.created_at)],
            pending && ["Expires", relative(r.expires_at)],
            ["Approval", r.passkey_required ? "Passkey" : "Tap"],
            r.decided_at && [
              "Decided",
              `${absolute(r.decided_at)}${r.decision_via ? ` via ${r.decision_via}` : ""}`,
            ],
            r.read_only !== null && ["Read only", r.read_only ? "Yes" : "No"],
          ]}
        />
        <ArgsPreview value={r.args_preview} />
        <p className="text-xs text-muted-foreground">
          Args hash <Code className="break-all">{r.args_hash}</Code>
        </p>
      </PageSection>
      {pending && canWeb && (
        <PageSection>
          {gate.blocked && <PasskeyNotice />}
          <FieldError>{error}</FieldError>
          <DecisionBar
            approveLabel={
              r.passkey_required ? "Approve with passkey" : "Approve"
            }
            disabled={gate.blocked}
            busy={busy}
            onApprove={() => void decide("approved")}
            onDeny={() => void decide("denied")}
          />
        </PageSection>
      )}
      {pending && !canWeb && (
        <Alert variant="warning" announce={false}>
          <AlertDescription>
            Its policy doesn't allow deciding it here.
          </AlertDescription>
        </Alert>
      )}
      {!pending && error && <FieldError>{error}</FieldError>}
    </AppPage>
  );
}
