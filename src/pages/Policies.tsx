import {
  AppPage,
  Badge,
  Button,
  Code,
  ConfirmDialog,
  DataList,
  DataListItem,
  EmptyState,
  Field,
  ActionMessage,
  isUserCancel,
  Input,
  ListRow,
  ListRowContent,
  ListRowMeta,
  ListRowTitle,
  PageSection,
  Textarea,
  TextLink,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useMatch, useNavigate, useParams } from "react-router-dom";
import type { ApprovalPolicy, PolicyList } from "../gen/api";
import { api, errorMessage } from "../lib/api";
import { plural } from "../lib/format";
import { stepUp } from "../lib/passkey";

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const TEMPLATE = JSON.stringify(
  { default: "writes", tools: {}, strength: "any" },
  null,
  2,
);

const DEFAULT: Record<ApprovalPolicy["default"] & string, string> = {
  none: "Nothing gated by default",
  writes: "Writes gated by default",
  all: "Every call gated by default",
};

function summary(p: ApprovalPolicy): string {
  const rules = Object.keys(p.tools ?? {}).length;
  const base = DEFAULT[p.default ?? "none"] ?? `Default ${p.default}`;
  return rules ? `${base} · ${plural(rules, "tool rule")}` : base;
}

const FORMAT: Array<[string, string]> = [
  [
    "default",
    "none, writes or all: what gates a tool with no rule of its own.",
  ],
  [
    "tools",
    'Rules by tool name or glob: "never", "always", "writes", or { "when": … }. An exact name beats a glob, a glob beats the default.',
  ],
  [
    "when",
    '{ "arg", "equals" | "matches" | "in" | "not_in" }, "new_recipient", { "new_recipient": { "keys": […] } }, { "any": [conditions] } (at least one holds; no new_recipient), or { "all": [conditions] } (members may be an any; at most one new_recipient). not_in holds when the argument is missing or off the list.',
  ],
  ["strength", "any, or strong to require a passkey on the web."],
  [
    "methods",
    'Discord buttons work on any-strength requests unless it lists "no-discord".',
  ],
];

function PolicyFormat() {
  return (
    <div id="policy-format" className="space-y-2 text-sm text-muted-foreground">
      <p className="font-medium">Policy format</p>
      {FORMAT.map(([k, v]) => (
        <p key={k}>
          <Code>{k}</Code> {v}
        </p>
      ))}
    </div>
  );
}

function Editor({ slug, initial }: { slug: string | null; initial: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const original = initial;
  const [name, setName] = useState("");
  const [text, setText] = useState(original);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => setText(original), [original]);
  const target = slug ?? name.trim();

  async function submit(body: ApprovalPolicy | null) {
    setError(null);
    setSaving(true);
    try {
      const assertion = await stepUp("policy");
      await api(`/policies/${encodeURIComponent(target)}`, {
        method: "POST",
        body: { policy: body, assertion },
      });
      await queryClient.invalidateQueries({ queryKey: ["policies"] });
      navigate("/policies");
    } catch (err) {
      // A dismissed passkey prompt is not an error.
      if (!isUserCancel(err)) setError(errorMessage(err));
      setRemoving(false);
    } finally {
      setSaving(false);
    }
  }

  function save() {
    if (!SLUG.test(target)) {
      setError("Server slug: lowercase letters, digits and dashes.");
      return;
    }
    let parsed: ApprovalPolicy;
    try {
      parsed = JSON.parse(text) as ApprovalPolicy;
    } catch {
      setError("Not valid JSON.");
      return;
    }
    void submit(parsed);
  }

  return (
    <PageSection>
      {slug === null && (
        <Field label="Server slug" className="sm:w-72">
          <Input
            value={name}
            maxLength={64}
            placeholder="obsidian"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
      )}
      <PolicyFormat />
      <Field label="Policy JSON">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          rows={Math.min(28, Math.max(8, text.split("\n").length + 1))}
          className="font-mono text-xs"
          aria-describedby="policy-format"
        />
      </Field>
      <ActionMessage tone="error">{error}</ActionMessage>
      <div className="flex items-center gap-4">
        <Button
          onClick={save}
          loading={saving && !removing}
          disabled={saving || (slug !== null && text === original)}
        >
          {slug === null ? "Add policy" : "Save"}
        </Button>
        <TextLink asChild>
          <Link to="/policies">Cancel</Link>
        </TextLink>
        {slug !== null && (
          <Button
            variant="ghost-destructive"
            className="ml-auto"
            disabled={saving}
            onClick={() => setRemoving(true)}
          >
            Remove policy
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove the ${slug} policy?`}
        description="Calls to this server stop being gated. You'll confirm with a passkey first."
        confirmLabel="Remove"
        destructive
        loading={saving && removing}
        onConfirm={() => void submit(null)}
      />
    </PageSection>
  );
}

export function Policies() {
  const { slug } = useParams();
  const isNew = useMatch("/policies/new") !== null;
  const q = useQuery({
    queryKey: ["policies"],
    queryFn: () => api<PolicyList>("/policies"),
  });
  const crumbs = [{ label: "Policies", href: "/policies" }];
  if (q.isPending || q.isError)
    return (
      <AppPage
        title="Policies"
        status={q.isPending ? "loading" : "error"}
        error={q.isError ? "Policies couldn’t be loaded." : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  const policies = [...q.data.policies].sort((a, b) =>
    a.slug.localeCompare(b.slug),
  );
  const current = slug ? policies.find((p) => p.slug === slug) : undefined;

  if (isNew)
    return (
      <AppPage
        title="New policy"
        linkAs={Link}
        breadcrumbs={[...crumbs, { label: "New policy" }]}
      >
        <Editor slug={null} initial={TEMPLATE} />
      </AppPage>
    );

  if (slug)
    return (
      <AppPage
        title={slug}
        linkAs={Link}
        breadcrumbs={[...crumbs, { label: slug }]}
      >
        {current ? (
          <Editor
            slug={slug}
            initial={JSON.stringify(current.policy, null, 2)}
          />
        ) : (
          <EmptyState>No policy for {slug}.</EmptyState>
        )}
      </AppPage>
    );

  return (
    <AppPage
      title="Policies"
      actions={
        <Button asChild>
          <Link to="/policies/new">New policy</Link>
        </Button>
      }
    >
      <PageSection>
        {policies.length === 0 ? (
          <EmptyState>No policies.</EmptyState>
        ) : (
          <DataList>
            {policies.map(({ slug: s, policy }) => (
              <DataListItem key={s}>
                <Link
                  to={`/policies/${encodeURIComponent(s)}`}
                  className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ListRow className="py-2.5">
                    <ListRowContent>
                      <ListRowTitle>
                        <span className="font-medium">{s}</span>
                        {policy.strength === "strong" && (
                          <Badge size="sm" tone="info">
                            Passkey
                          </Badge>
                        )}
                      </ListRowTitle>
                      <ListRowMeta>{summary(policy)}</ListRowMeta>
                    </ListRowContent>
                  </ListRow>
                </Link>
              </DataListItem>
            ))}
          </DataList>
        )}
      </PageSection>
    </AppPage>
  );
}
