import { CodeBlock } from "@shcallaway/gui";

/** Policy changes carry a line-by-line before/after in `policy_diff`. */
function policyDiff(value: unknown): string[] {
  const lines = (value as { policy_diff?: unknown } | null)?.policy_diff;
  return Array.isArray(lines) ? lines.map(String) : [];
}

function PolicyDiff({ lines }: { lines: string[] }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Approval policy change</p>
      <pre className="max-h-96 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
        {lines.map((line, i) => (
          <span
            key={`${i}:${line}`}
            className={
              line.startsWith("+ ")
                ? "block text-success"
                : line.startsWith("- ")
                  ? "block text-destructive"
                  : "block text-muted-foreground"
            }
          >
            {line}
          </span>
        ))}
      </pre>
    </div>
  );
}

/** The gateway's redacted args preview (secrets already masked server-side). */
export function ArgsPreview({
  value,
  label = "Arguments",
}: {
  value: unknown;
  label?: string;
}) {
  if (value === null || value === undefined) return null;
  const text =
    typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const diff = policyDiff(value);
  return (
    <div className="space-y-3">
      {diff.length > 0 && <PolicyDiff lines={diff} />}
      <CodeBlock
        value={text}
        label={label}
        wrap
        className="max-h-96 overflow-auto"
      />
    </div>
  );
}
