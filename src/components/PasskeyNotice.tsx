import { Alert, AlertDescription, TextLink } from "@shcallaway/gui";
import { Link } from "react-router-dom";
import { usePasskeys } from "../lib/passkeys";

/**
 * Whether a strong approval can be given here: needs a passkey bound to this
 * site. `blocked` is false while the passkey list is still loading.
 */
export function usePasskeyGate(required: boolean) {
  const q = usePasskeys();
  const blocked =
    required && q.data !== undefined && q.data.passkeys.length === 0;
  return { blocked };
}

export function PasskeyNotice() {
  return (
    <Alert variant="warning" announce={false}>
      <AlertDescription>
        This needs a passkey.{" "}
        <TextLink asChild>
          <Link to="/passkeys">Add one first</Link>
        </TextLink>
        .
      </AlertDescription>
    </Alert>
  );
}
