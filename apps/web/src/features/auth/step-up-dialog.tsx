import { adminSecurityCodes, adminStepUpMinutes } from "@repo/contracts";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@repo/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, authClient, type Session } from "../../lib/auth-client";
import { publishAuthChange } from "../../lib/auth-events";
import { type StepUpPrompt, useStepUpPrompt } from "../../lib/step-up";
import { friendlyAuthError } from "./errors";
import { sessionKey } from "./queries";

// The browser's own passkey prompt was closed: not worth an error.
const cancelled = (message?: string) =>
  /cancel|abort|not allowed|timed out/i.test(message ?? "");

function StepUp({ prompt }: { prompt: StepUpPrompt }) {
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<"setup" | "confirm">(
    prompt.code === adminSecurityCodes.passkeySetupRequired
      ? "setup"
      : "confirm",
  );
  const [added, setAdded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function fail(result: { message?: string; status?: number; code?: string }) {
    setBusy(false);
    if (!cancelled(result.message))
      setError(
        friendlyAuthError(
          new ApiError(
            result.message ?? "That didn't work",
            result.status,
            result.code,
          ),
        ),
      );
  }

  async function addPasskey() {
    setBusy(true);
    setError(null);
    const result = await authClient.passkey.addPasskey({});
    if (result?.error) return fail(result.error);
    setBusy(false);
    setAdded(true);
    setStage("confirm");
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    const before = queryClient.getQueryData<Session | null>(sessionKey);
    // A passkey sign-in opens a new session; that session is what counts.
    const result = await authClient.signIn.passkey();
    if (result?.error) return fail(result.error);
    if (before && result.data?.user.id !== before.user.id) {
      // Another account's passkey: that account is now signed in here.
      window.location.assign("/dashboard");
      return;
    }
    // The new session starts in the first organisation; go back to the one
    // in use.
    const organizationId = before?.session.activeOrganizationId;
    if (organizationId)
      await authClient.organization.setActive({ organizationId });
    await queryClient.invalidateQueries({ queryKey: sessionKey });
    publishAuthChange();
    prompt.settle(true);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && prompt.settle(false)}>
      <DialogContent>
        {stage === "setup" ? (
          <>
            <DialogTitle>Add a passkey for admin changes</DialogTitle>
            <DialogDescription>
              Admin changes need a passkey, so a stolen password or session
              can't make them. Add one now with Face ID, Touch ID, Windows Hello
              or a security key, then confirm with it.
            </DialogDescription>
          </>
        ) : (
          <>
            <DialogTitle>Confirm it's you</DialogTitle>
            <DialogDescription>
              {added && "Passkey added. "}Admin changes need a passkey sign-in
              from the last {adminStepUpMinutes} minutes. Once you confirm, what
              you were doing carries on.
            </DialogDescription>
          </>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        <DialogFooter>
          <Button variant="secondary" onClick={() => prompt.settle(false)}>
            Cancel
          </Button>
          {stage === "setup" ? (
            <Button loading={busy} onClick={() => void addPasskey()}>
              Add passkey
            </Button>
          ) : (
            <Button loading={busy} onClick={() => void confirm()}>
              Use passkey
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Answers the server's passkey step-up wherever an admin change is made. */
export function StepUpDialog() {
  const prompt = useStepUpPrompt();
  return prompt ? <StepUp key={prompt.id} prompt={prompt} /> : null;
}
