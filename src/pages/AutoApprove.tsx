import {
  Alert,
  AlertDescription,
  AlertActions,
  AppPage,
  Badge,
  Button,
  Field,
  FieldError,
  SectionHeader,
  Select,
  SettingsSection,
  TextLink,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LiveWindowStatus, useTurnOff } from "../components/AutoApprove";
import { PasskeyNotice } from "../components/PasskeyNotice";
import { ServerPicker } from "../components/ServerPicker";
import { StickyBar } from "../components/StickyBar";
import type { AutoApproveState, AutoApproveWindow } from "../gen/api";
import { api, errorMessage } from "../lib/api";
import {
  AUTO_APPROVE_KEY,
  DURATIONS,
  MODE_TITLES,
  type Mode,
  recentServers,
  useLiveMode,
  useRecentRequests,
  type WindowKind,
} from "../lib/autoApprove";
import { stepUp } from "../lib/passkey";
import { usePasskeys } from "../lib/passkeys";

const MODES: ReadonlyArray<{ mode: Mode; description: string }> = [
  { mode: "manual", description: "Every gated call asks you." },
  {
    mode: "ai",
    description: "Routine calls run on their own, risky ones ask you.",
  },
  {
    mode: "all",
    description: "Eligible calls run without review.",
  },
];

/** Pick how gated calls are decided: Manual, AI review, or Everything. */
export function AutoApprove() {
  const live = useLiveMode();
  const { query } = live;
  return (
    <AppPage
      breadcrumbs={[
        { label: "Approvals", href: "/" },
        { label: "Approval mode" },
      ]}
      linkAs={Link}
      title="Approval mode"
      status={query.isPending ? "loading" : query.isError ? "error" : "ready"}
      error={query.isError ? "Approval mode couldn’t be loaded." : undefined}
      onRetry={() => void query.refetch()}
      description={
        <>
          Always asks you: Face ID actions and tools in{" "}
          <TextLink asChild>
            <Link to="/always-ask">Always ask me</Link>
          </TextLink>
          .
        </>
      }
    >
      {query.data && <ModePicker state={query.data} window={live.window} />}
    </AppPage>
  );
}

function ModeOption({
  title,
  description,
  checked,
  live,
  disabled,
  onSelect,
}: {
  title: string;
  description: string;
  checked: boolean;
  live: boolean;
  disabled: boolean;
  onSelect(): void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border-default p-4 has-[:checked]:border-action-primary has-[:checked]:bg-surface-selected has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
      <input
        type="radio"
        name="approval-mode"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
      />
      <span
        aria-hidden
        className="mt-0.5 size-4 shrink-0 rounded-full border-2 border-border-control peer-checked:border-action-primary peer-checked:bg-action-primary"
      />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="text-sm text-muted-foreground">{description}</span>
      </span>
      {live && (
        <Badge size="sm" tone="info" className="shrink-0">
          On
        </Badge>
      )}
    </label>
  );
}

function ModePicker({
  state,
  window,
}: {
  state: AutoApproveState;
  window: AutoApproveWindow | null;
}) {
  const queryClient = useQueryClient();
  const passkeys = usePasskeys();
  const recent = useRecentRequests();
  const liveMode: Mode = window ? window.kind : "manual";
  // The selection starts on the live mode and snaps back to it when that changes
  // (a window ends or is turned off); only AI review and Everything can be drafts.
  const [mode, setMode] = useState<Mode>(liveMode);
  const lastLive = useRef(liveMode);
  useEffect(() => {
    if (lastLive.current === liveMode) return;
    lastLive.current = liveMode;
    setMode(liveMode);
  }, [liveMode]);
  // Each mode keeps its own server selection.
  const [picked, setPicked] = useState<Record<WindowKind, Set<string>>>({
    ai: new Set(),
    all: new Set(),
  });
  const [scope, setScope] = useState<Record<WindowKind, "all" | "selected">>({
    ai: "all",
    all: "all",
  });
  const [durationDraft, setDurationDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noPasskey =
    passkeys.data !== undefined && passkeys.data.passkeys.length === 0;

  const { servers } = state;
  const kind: WindowKind | null = mode === "manual" ? null : mode;
  const showingLive = mode === liveMode;
  const configuring = kind !== null && !showingLive;
  const chosen = new Set(
    kind ? servers.filter((slug) => picked[kind].has(slug)) : [],
  );
  const listed = kind !== null && scope[kind] === "selected";
  const needsServers = configuring && listed && chosen.size === 0;
  const duration =
    DURATIONS.find((d) =>
      durationDraft === undefined
        ? d.seconds === state.last_duration_seconds
        : String(d.seconds) === durationDraft,
    ) ?? DURATIONS[0];
  const {
    turnOff,
    busy: turningOff,
    error: turnOffError,
  } = useTurnOff(window?.id);

  async function turnOn() {
    if (
      !kind ||
      !configuring ||
      needsServers ||
      busy ||
      turningOff ||
      noPasskey
    )
      return;
    setBusy(true);
    setError(null);
    try {
      const assertion = await stepUp("auto-approve");
      // The gateway replaces the old window in the same transaction as saving.
      const next = await api<AutoApproveState>("/auto-approve", {
        method: "POST",
        body: {
          kind,
          // The gateway stores [] as a wildcard, including future servers.
          // A selected list stays explicit even if it names every current server.
          servers: listed ? [...chosen].sort().map((slug) => ({ slug })) : [],
          duration_seconds: duration.seconds,
          assertion,
        },
      });
      await queryClient.cancelQueries({ queryKey: AUTO_APPROVE_KEY });
      queryClient.setQueryData(AUTO_APPROVE_KEY, next);
      setDurationDraft(undefined);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: AUTO_APPROVE_KEY });
    }
  }

  return (
    <>
      <div className="grid gap-6">
        <section className="grid gap-3" aria-label="Mode">
          <SectionHeader title="Mode" />
          <div role="radiogroup" aria-label="Mode" className="grid gap-2">
            {MODES.map((m) => (
              <ModeOption
                key={m.mode}
                title={MODE_TITLES[m.mode]}
                description={m.description}
                checked={mode === m.mode}
                live={liveMode === m.mode}
                disabled={busy || turningOff}
                onSelect={() => {
                  setError(null);
                  if (m.mode === "manual") setDurationDraft(undefined);
                  setMode(m.mode);
                }}
              />
            ))}
          </div>
          {configuring && (
            <Field label="Duration" className="sm:w-72">
              <Select
                disabled={busy || turningOff}
                value={String(duration.seconds)}
                onChange={(event) => setDurationDraft(event.target.value)}
              >
                {DURATIONS.map(({ seconds, label }) => (
                  <option key={String(seconds)} value={String(seconds)}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {mode === "ai" && !state.ai_live && (
            <Alert variant="warning" announce={false}>
              <AlertDescription>
                The AI reviewer is still in trial: it reviews every call but all
                of them ask you.
              </AlertDescription>
            </Alert>
          )}
        </section>

        {window && (
          <Alert
            variant={window.kind === "ai" ? "info" : "warning"}
            announce={false}
          >
            <LiveWindowStatus window={window} />
            <AlertActions>
              <Button
                variant="outline"
                size="sm"
                loading={turningOff}
                disabled={busy || turningOff}
                onClick={() => void turnOff()}
              >
                Turn off
              </Button>
            </AlertActions>
            <FieldError>{turnOffError}</FieldError>
          </Alert>
        )}

        {configuring && kind && (
          <>
            <SettingsSection title="Server scope">
              <fieldset disabled={busy || turningOff} className="grid gap-3">
                <legend className="sr-only">Server scope</legend>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                  <input
                    type="radio"
                    name="server-scope"
                    className="size-4 shrink-0 accent-action-primary"
                    checked={!listed}
                    onChange={() => setScope({ ...scope, [kind]: "all" })}
                  />
                  All servers (including ones added later)
                </label>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                  <input
                    type="radio"
                    name="server-scope"
                    className="size-4 shrink-0 accent-action-primary"
                    checked={listed}
                    onChange={() => setScope({ ...scope, [kind]: "selected" })}
                  />
                  Only these servers…
                </label>
                {listed &&
                  (servers.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No servers are available to select.
                    </p>
                  ) : (
                    <ServerPicker
                      key={kind}
                      servers={servers}
                      recent={recentServers(recent.data, state)}
                      picked={chosen}
                      onChange={(next) =>
                        setPicked({ ...picked, [kind]: next })
                      }
                    />
                  ))}
              </fieldset>
            </SettingsSection>

            {noPasskey && <PasskeyNotice />}
          </>
        )}
      </div>

      {configuring && (
        <StickyBar pinned className="grid gap-2 sm:justify-items-start">
          <FieldError>{error}</FieldError>
          {needsServers && servers.length > 0 && (
            <p className="text-center text-sm text-muted-foreground sm:text-left">
              Pick at least one server.
            </p>
          )}
          <Button
            size="lg"
            loading={busy}
            disabled={busy || turningOff || needsServers || noPasskey}
            onClick={() => void turnOn()}
          >
            {window ? `Switch to ${MODE_TITLES[mode]}` : "Start"} (Face ID)
          </Button>
        </StickyBar>
      )}
    </>
  );
}
