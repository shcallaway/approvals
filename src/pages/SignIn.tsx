import { ActionMessage, AuthScreen, Button } from "@shcallaway/gui";
import { useState } from "react";
import { useLocation } from "react-router-dom";
import { signInUrl } from "../lib/api";

const ERRORS: Record<string, string> = {
  denied: "This account isn't allowed to use Approvals.",
  state: "The sign-in link expired. Try again.",
  exchange: "Sign-in failed. Try again.",
  provider: "Sign-in failed. Try again.",
};

export function SignIn({
  label = "Continue with SSO",
  unavailable = false,
}: {
  label?: string;
  unavailable?: boolean;
}) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const authError = params.get("auth_error");
  const [redirecting, setRedirecting] = useState(false);
  params.delete("auth_error");
  const query = params.toString();
  const returnTo = `${location.pathname}${query ? `?${query}` : ""}`;

  return (
    <AuthScreen
      title="Approvals"
      description="Review and decide the actions your agents are waiting on."
    >
      <Button
        className="w-full"
        loading={redirecting}
        disabled={redirecting}
        onClick={() => {
          setRedirecting(true);
          window.location.assign(signInUrl(returnTo));
        }}
      >
        {redirecting ? "Redirecting…" : label}
      </Button>
      <ActionMessage tone="error" className="mt-3">
        {authError
          ? (ERRORS[authError] ?? ERRORS.provider)
          : unavailable
            ? "Approvals is unreachable right now."
            : null}
      </ActionMessage>
    </AuthScreen>
  );
}
