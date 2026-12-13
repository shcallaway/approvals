import {
  Button,
  Checkbox,
  DataList,
  DataListItem,
  EmptyState,
  FilterBar,
  SectionHeader,
} from "@shcallaway/gui";
import { useState } from "react";

/** How many recently used servers are lifted to the top. */
const RECENT_LIMIT = 6;

/** Searchable server checklist: recently used first, the rest A to Z. */
export function ServerPicker({
  servers,
  recent,
  picked,
  onChange,
}: {
  servers: string[];
  /** Slugs by last use, newest first; unknown slugs are ignored. */
  recent: string[];
  picked: ReadonlySet<string>;
  onChange(next: Set<string>): void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const sorted = [...servers].sort((a, b) => a.localeCompare(b));
  const visible = q
    ? sorted.filter((s) => s.toLowerCase().includes(q))
    : sorted;
  const top = q
    ? []
    : recent.filter((s) => servers.includes(s)).slice(0, RECENT_LIMIT);
  const rest = visible.filter((s) => !top.includes(s));

  const setMany = (slugs: string[], on: boolean) => {
    const next = new Set(picked);
    for (const s of slugs) {
      if (on) next.add(s);
      else next.delete(s);
    }
    onChange(next);
  };

  const row = (slug: string) => (
    <DataListItem key={slug}>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2">
        <Checkbox
          checked={picked.has(slug)}
          onCheckedChange={(v) => setMany([slug], v === true)}
          className="shrink-0"
        />
        <span className="min-w-0 truncate text-sm">{slug}</span>
      </label>
    </DataListItem>
  );

  return (
    <div className="grid gap-3">
      <FilterBar
        search={{
          value: query,
          onChange: (e) => setQuery(e.target.value),
          placeholder: "Search servers",
          "aria-label": "Search servers",
        }}
      />
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="tabular-nums text-muted-foreground">
          {picked.size} selected
        </span>
        <span className="flex gap-4">
          <Button
            variant="link"
            size="sm"
            onClick={() => setMany(visible, true)}
            disabled={visible.length === 0}
          >
            Select all
          </Button>
          <Button
            variant="link"
            size="sm"
            onClick={() => setMany(visible, false)}
            disabled={visible.length === 0}
          >
            Select none
          </Button>
        </span>
      </div>
      {visible.length === 0 ? (
        <EmptyState>No server matches “{query.trim()}”.</EmptyState>
      ) : (
        <>
          {top.length > 0 && (
            <>
              <SectionHeader title="Recently used" />
              <DataList>{top.map(row)}</DataList>
            </>
          )}
          {top.length > 0 && rest.length > 0 && (
            <SectionHeader title="Other servers" />
          )}
          {rest.length > 0 && <DataList>{rest.map(row)}</DataList>}
        </>
      )}
    </div>
  );
}
