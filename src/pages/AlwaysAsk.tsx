import {
  Checkbox,
  Code,
  ConfirmDialog,
  DataList,
  DataListItem,
  EntityListPage,
  ActionMessage,
  Badge,
  isUserCancel,
  FilterBar,
  ListRow,
  ListRowContent,
  ListRowDescription,
  ListRowMeta,
  ListRowTitle,
  ListRowTrailing,
  SectionHeader,
} from "@shcallaway/gui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { PinSetResult } from "../gen/api";
import { api, errorMessage } from "../lib/api";
import { plural } from "../lib/format";
import { stepUp } from "../lib/passkey";
import {
  globMatches,
  PINS_KEY,
  type PinTool,
  pinnedFirst,
  pinServerKey,
  usePinServer,
  usePins,
} from "../lib/pins";

const CRUMB = { label: "Always ask me", href: "/always-ask" };

/** Servers whose tools can be pinned; pinned servers first. */
export function AlwaysAsk() {
  const pins = usePins();
  const [query, setQuery] = useState("");
  const all = [...(pins.data?.servers ?? [])].sort(
    (a, b) =>
      Number(b.strong || b.rules.length > 0) -
        Number(a.strong || a.rules.length > 0) || a.slug.localeCompare(b.slug),
  );
  const q = query.trim().toLowerCase();
  const servers = q ? all.filter((s) => s.slug.includes(q)) : all;
  return (
    <EntityListPage
      title="Always ask me"
      description="Tools that always wait for you, even during auto-approve."
      linkAs={Link}
      status={
        pins.isPending
          ? "loading"
          : pins.isError
            ? "error"
            : all.length === 0
              ? "empty"
              : servers.length === 0
                ? "no-results"
                : "ready"
      }
      error={pins.isError ? errorMessage(pins.error) : undefined}
      onRetry={() => void pins.refetch()}
      onClearFilters={() => setQuery("")}
      filters={
        <FilterBar
          search={{
            value: query,
            onChange: (e) => setQuery(e.target.value),
            placeholder: "Search servers",
            "aria-label": "Search servers",
          }}
        />
      }
    >
      <DataList>
        {servers.map((s) => (
          <DataListItem key={s.slug}>
            <Link to={`/always-ask/${encodeURIComponent(s.slug)}`}>
              <ListRow>
                <ListRowContent>
                  <ListRowTitle>
                    <span className="min-w-0 truncate font-medium">
                      {s.slug}
                    </span>
                  </ListRowTitle>
                  <ListRowMeta>
                    {s.strong
                      ? "Every tool asks, with your passkey"
                      : s.pinned_count !== null
                        ? s.pinned_count === 0
                          ? "None pinned"
                          : `${s.pinned_count} pinned`
                        : s.rules.length === 0
                          ? "None pinned"
                          : "Some pinned"}
                  </ListRowMeta>
                </ListRowContent>
              </ListRow>
            </Link>
          </DataListItem>
        ))}
      </DataList>
    </EntityListPage>
  );
}

function Row({
  tool,
  strong,
  busy,
  onToggle,
}: {
  tool: PinTool;
  strong: boolean;
  busy: boolean;
  onToggle(on: boolean): void;
}) {
  const glob = tool.pinned_by.find((p) => p.kind === "glob");
  const idle = tool.pinned && tool.held === "never" && !strong;
  return (
    <DataListItem className="flex items-center">
      {!strong && (
        <Checkbox
          checked={tool.pinned}
          disabled={busy}
          onCheckedChange={(v) => onToggle(v === true)}
          className="mx-3 shrink-0"
          aria-label={`Always ask me for ${tool.title ?? tool.name}`}
        />
      )}
      <ListRow interactive={false} className="min-w-0 flex-1 py-2.5 pl-1">
        <ListRowContent>
          <ListRowTitle>
            <span className="min-w-0 truncate font-medium">
              {tool.title ?? tool.name}
            </span>
          </ListRowTitle>
          {tool.description && (
            <ListRowDescription className="truncate">
              {tool.description}
            </ListRowDescription>
          )}
        </ListRowContent>
        {((!strong && glob) || idle) && (
          <ListRowTrailing>
            {!strong && glob && (
              <Badge
                size="sm"
                tone="neutral"
                title="Pinned with every tool matching this pattern"
              >
                via {glob.pattern}
              </Badge>
            )}
            {idle && (
              <Badge
                size="sm"
                tone="neutral"
                title="Runs without asking today, so this pin has no effect yet"
              >
                No effect yet
              </Badge>
            )}
          </ListRowTrailing>
        )}
      </ListRow>
    </DataListItem>
  );
}

/** One server's tools, each with its "Always ask me" switch. */
export function AlwaysAskServer() {
  const { slug = "" } = useParams();
  const queryClient = useQueryClient();
  const server = usePinServer(slug);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [globOff, setGlobOff] = useState<{
    tool: PinTool;
    patterns: string[];
  } | null>(null);

  const detail = server.data;
  const strong = detail?.strong ?? false;
  const tools = [...(detail?.tools ?? [])].sort(pinnedFirst);
  const q = query.trim().toLowerCase();
  const shown = q
    ? tools.filter((t) =>
        `${t.name} ${t.title ?? ""} ${t.description}`.toLowerCase().includes(q),
      )
    : tools;
  const effectivePins = tools.filter((t) => t.pinned && t.held !== "never");
  const idlePins = shown.filter((t) => t.pinned && t.held === "never");
  const listed = strong ? shown : shown.filter((t) => !idlePins.includes(t));

  async function send(
    tool: PinTool,
    pinned: boolean,
    removePatterns?: string[],
  ) {
    setBusy(tool.name);
    setError(null);
    try {
      // Pinning tightens; only turning a switch off asks for Face ID.
      const assertion = pinned ? undefined : await stepUp("pins");
      await api<PinSetResult>("/pins", {
        method: "POST",
        body: {
          server: slug,
          tool: tool.name,
          pinned,
          ...(removePatterns ? { remove_patterns: removePatterns } : {}),
          ...(assertion ? { assertion } : {}),
        },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: pinServerKey(slug) }),
        queryClient.invalidateQueries({ queryKey: PINS_KEY, exact: true }),
      ]);
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
      await queryClient.invalidateQueries({ queryKey: pinServerKey(slug) });
    } finally {
      setBusy(null);
      setGlobOff(null);
    }
  }

  function toggle(tool: PinTool, on: boolean) {
    if (on) return void send(tool, true);
    const globs = tool.pinned_by
      .filter((p) => p.kind === "glob")
      .map((p) => p.pattern);
    if (globs.length > 0) setGlobOff({ tool, patterns: globs });
    else void send(tool, false);
  }

  const covered = globOff
    ? tools.filter((t) => globOff.patterns.some((p) => globMatches(p, t.name)))
    : [];

  return (
    <EntityListPage
      title={slug}
      description={strong ? "Every tool asks, with your passkey." : undefined}
      meta={
        detail && !strong && detail.tools_status === "ok"
          ? `${plural(effectivePins.length, "effective pin")}`
          : undefined
      }
      breadcrumbs={[CRUMB, { label: slug }]}
      linkAs={Link}
      status={
        server.isPending
          ? "loading"
          : server.isError
            ? "error"
            : detail?.tools_status === "unavailable"
              ? "error"
              : detail?.tools_status !== "ok"
                ? "empty"
                : shown.length === 0
                  ? "no-results"
                  : "ready"
      }
      error={
        server.isError || detail?.tools_status === "unavailable"
          ? "Couldn’t load this server’s tools."
          : undefined
      }
      onRetry={() => void server.refetch()}
      emptyState={
        <ActionMessage tone="error">
          {detail?.tools_status === "query_first"
            ? "This server has no fixed tool list to pin."
            : "Can't reach this server to list its tools right now."}
        </ActionMessage>
      }
      onClearFilters={() => setQuery("")}
      filters={
        <FilterBar
          search={{
            value: query,
            onChange: (e) => setQuery(e.target.value),
            placeholder: "Search tools",
            "aria-label": "Search tools",
          }}
        />
      }
    >
      <ActionMessage tone="error">{error}</ActionMessage>
      <DataList>
        {listed.map((tool) => (
          <Row
            key={tool.name}
            tool={tool}
            strong={strong}
            busy={busy === tool.name}
            onToggle={(on) => toggle(tool, on)}
          />
        ))}
      </DataList>
      {!strong && idlePins.length > 0 && (
        <>
          <SectionHeader title="Pins with no effect" />
          <DataList>
            {idlePins.map((tool) => (
              <Row
                key={tool.name}
                tool={tool}
                strong={false}
                busy={busy === tool.name}
                onToggle={(on) => toggle(tool, on)}
              />
            ))}
          </DataList>
        </>
      )}
      <ConfirmDialog
        open={globOff !== null}
        onOpenChange={(open) => !open && setGlobOff(null)}
        title={
          globOff
            ? `Remove the ${globOff.patterns.join(", ")} ${globOff.patterns.length === 1 ? "pin" : "pins"}?`
            : ""
        }
        description={
          globOff && (
            <>
              This pin covers {plural(covered.length, "tool")}. Removing it
              stops asking about all of them. You'll confirm with Face ID.
              <ul className="mt-3 max-h-40 list-none space-y-1 overflow-y-auto">
                {covered.map((t) => (
                  <li key={t.name} className="truncate">
                    {t.title ?? t.name}
                  </li>
                ))}
              </ul>
            </>
          )
        }
        confirmLabel={`Remove (${plural(covered.length, "tool")})`}
        destructive
        loading={busy !== null}
        onConfirm={() =>
          globOff && void send(globOff.tool, false, globOff.patterns)
        }
      />
    </EntityListPage>
  );
}
