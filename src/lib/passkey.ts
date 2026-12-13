/**
 * WebAuthn ceremonies run here, in the browser on this origin; the gateway
 * issues the options and verifies the result (relayed by the BFF).
 */
import {
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import { api } from "./api";

type StepUpPurpose =
  | "passkey-add"
  | "passkey-delete"
  | "policy"
  | "auto-approve"
  | "pins";

/** Assertion over options the gateway issued for `optionsPath`. */
export async function assertFor(
  optionsPath: string,
  body: unknown = {},
): Promise<unknown> {
  const optionsJSON = await api<PublicKeyCredentialRequestOptionsJSON>(
    optionsPath,
    { method: "POST", body },
  );
  return startAuthentication({ optionsJSON });
}

/** Step-up assertion, or undefined when no passkey is registered yet. */
export async function stepUp(purpose: StepUpPurpose): Promise<unknown> {
  const res = await api<
    | { required: false }
    | { required: true; options: PublicKeyCredentialRequestOptionsJSON }
  >("/step-up/options", { method: "POST", body: { purpose } });
  if (!res.required) return undefined;
  return startAuthentication({ optionsJSON: res.options });
}

export async function registerPasskey(name: string): Promise<void> {
  const assertion = await stepUp("passkey-add");
  const optionsJSON = await api<PublicKeyCredentialCreationOptionsJSON>(
    "/passkeys/options",
    { method: "POST", body: { assertion } },
  );
  const response = await startRegistration({ optionsJSON });
  await api("/passkeys", { method: "POST", body: { response, name } });
}

/** True when a passkey bound to `rpId` can be used on this page's host. */
export function usableHere(rpId: string): boolean {
  const host = window.location.hostname;
  return host === rpId || host.endsWith(`.${rpId}`);
}
