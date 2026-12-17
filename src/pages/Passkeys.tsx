import {
  Alert,
  AlertDescription,
  AppPage,
  Badge,
  Button,
  ConfirmDialog,
  DataList,
  DataListItem,
  EmptyState,
  Field,
  ActionMessage,
  isUserCancel,
  Input,
  ListRow,
  ListRowActions,
  ListRowContent,
  ListRowMeta,
  ListRowTitle,
  PageSection,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Passkey, PasskeyList } from "../gen/api";
import { api, errorMessage } from "../lib/api";
import { absolute, relative } from "../lib/format";
import { registerPasskey, stepUp, usableHere } from "../lib/passkey";

const MODE: Record<PasskeyList["mode"], string> = {
  enforce: "Required for strong approvals",
  shadow: "Checked but not required (shadow)",
  off: "Off",
};

export function Passkeys() {
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["passkeys"],
    queryFn: () => api<PasskeyList>("/passkeys"),
  });
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Passkey | null>(null);
  const [busyRemove, setBusyRemove] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["passkeys"] });

  async function add() {
    setAdding(true);
    setError(null);
    try {
      await registerPasskey(name.trim() || "Passkey");
      setName("");
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
    } finally {
      setAdding(false);
      await refresh();
    }
  }

  async function remove(p: Passkey) {
    setBusyRemove(true);
    setError(null);
    try {
      const assertion = await stepUp("passkey-delete");
      await api(`/passkeys/${encodeURIComponent(p.id)}/delete`, {
        method: "POST",
        body: { assertion },
      });
      setRemoving(null);
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
      setRemoving(null);
    } finally {
      setBusyRemove(false);
      await refresh();
    }
  }

  if (q.isPending || q.isError)
    return (
      <AppPage
        title="Passkeys"
        status={q.isPending ? "loading" : "error"}
        error={q.isError ? "Passkeys couldn’t be loaded." : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  const data = q.data;
  const unusable =
    data.passkeys.length > 0 && !data.passkeys.some((p) => usableHere(p.rp_id));

  return (
    <AppPage title="Passkeys">
      <PageSection>
        <p className="text-sm text-muted-foreground">{MODE[data.mode]}</p>
        {unusable && (
          <Alert variant="warning" announce={false}>
            <AlertDescription>
              None of your passkeys works on this site yet. Strong approvals and
              passkey or policy changes here need a passkey bound to{" "}
              {data.rp_id}.
            </AlertDescription>
          </Alert>
        )}
        {data.passkeys.length === 0 ? (
          <EmptyState>No passkeys.</EmptyState>
        ) : (
          <DataList>
            {data.passkeys.map((p) => (
              <DataListItem key={p.id}>
                <ListRow>
                  <ListRowContent>
                    <ListRowTitle>
                      <span className="min-w-0 truncate font-medium">
                        {p.name}
                      </span>
                      {!usableHere(p.rp_id) && (
                        <Badge size="sm" tone="neutral">
                          {p.rp_id}
                        </Badge>
                      )}
                    </ListRowTitle>
                    <ListRowMeta>
                      Added {absolute(p.created_at)}
                      {p.last_used_at
                        ? ` · used ${relative(p.last_used_at)}`
                        : " · never used"}
                    </ListRowMeta>
                  </ListRowContent>
                  <ListRowActions>
                    <Button
                      variant="ghost-destructive"
                      size="sm"
                      onClick={() => setRemoving(p)}
                    >
                      Remove
                    </Button>
                  </ListRowActions>
                </ListRow>
              </DataListItem>
            ))}
          </DataList>
        )}
      </PageSection>
      <PageSection>
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Field label="New passkey name" className="sm:w-72">
            <Input
              value={name}
              maxLength={80}
              placeholder="iPhone"
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Button type="submit" loading={adding} disabled={adding}>
            Add passkey
          </Button>
        </form>
        <ActionMessage tone="error">{error}</ActionMessage>
      </PageSection>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={`Remove "${removing?.name ?? ""}"?`}
        description={
          data.passkeys.length === 1
            ? "It's your only passkey: strong approvals stop working until you add another."
            : "You'll confirm with a passkey first."
        }
        confirmLabel="Remove"
        destructive
        loading={busyRemove}
        onConfirm={() => {
          if (removing) void remove(removing);
        }}
      />
    </AppPage>
  );
}
