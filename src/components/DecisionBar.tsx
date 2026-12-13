import { Button } from "@shcallaway/gui";
import { StickyBar } from "./StickyBar";

/** Sticky on phones so the decision is always one thumb away. */
export function DecisionBar({
  approveLabel,
  denyLabel = "Deny",
  onApprove,
  onDeny,
  busy,
  disabled,
}: {
  approveLabel: string;
  denyLabel?: string;
  onApprove(): void;
  onDeny(): void;
  busy: "approve" | "deny" | null;
  disabled?: boolean;
}) {
  return (
    <StickyBar className="flex gap-2">
      <Button
        variant="outline"
        className="flex-1 sm:flex-none"
        onClick={onDeny}
        loading={busy === "deny"}
        disabled={busy !== null}
      >
        {denyLabel}
      </Button>
      <Button
        className="flex-1 sm:flex-none"
        onClick={onApprove}
        loading={busy === "approve"}
        disabled={busy !== null || disabled}
      >
        {approveLabel}
      </Button>
    </StickyBar>
  );
}
