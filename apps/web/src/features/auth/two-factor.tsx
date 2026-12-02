import { Alert, Button, CheckboxField, Field, Input, OtpInput } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, KeyRound, Smartphone } from "lucide-react";
import { useId, useState } from "react";
import { analytics } from "../../lib/analytics";
import { authClient, unwrap } from "../../lib/auth-client";
import { landingAfterSignIn } from "../members/landing";
import { friendlyAuthError } from "./errors";
import { useResetAuthState } from "./hooks";
import { AuthLayout } from "./layout";

/**
 * The second step of a password sign-in for accounts with two-factor on. The
 * code submits itself once six digits are in; a backup code is the way out
 * when the phone isn't to hand.
 */
export function TwoFactorPage({ redirect }: { redirect?: string }) {
  const navigate = useNavigate();
  const reset = useResetAuthState();
  const backupId = useId();
  const [mode, setMode] = useState<"totp" | "backup">("totp");
  const [code, setCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(true);
  const verify = useMutation({
    mutationFn: async (value: string) =>
      mode === "totp"
        ? unwrap(
            await authClient.twoFactor.verifyTotp({ code: value, trustDevice }),
          )
        : unwrap(
            await authClient.twoFactor.verifyBackupCode({
              code: value.trim(),
              trustDevice,
            }),
          ),
    onSuccess: async () => {
      analytics.track("auth_flow_completed", {
        action: "sign-in",
        method: mode === "totp" ? "two-factor" : "backup-code",
      });
      await reset();
      // A member signing in from the site lands where the owner chose.
      const destination = new URL(
        await landingAfterSignIn(redirect),
        window.location.origin,
      );
      await navigate({
        to: destination.pathname,
        search: Object.fromEntries(destination.searchParams),
      });
    },
    onError: () => setCode(""),
  });
  return (
    <AuthLayout
      title={mode === "totp" ? "Enter your code" : "Use a backup code"}
      description={
        mode === "totp"
          ? "Open your authenticator app and enter the 6-digit code for this account."
          : "Enter one of the backup codes you saved when you turned on two-factor. Each works once."
      }
      footer={
        <Link
          to="/sign-in"
          search={{ redirect }}
          className="inline-flex items-center gap-1 font-[550]"
        >
          <ArrowLeft className="size-3" /> Back to sign in
        </Link>
      }
    >
      <form
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (code) verify.mutate(code);
        }}
      >
        {verify.error && (
          <Alert tone="danger">{friendlyAuthError(verify.error)}</Alert>
        )}
        {mode === "totp" ? (
          <div className="grid justify-items-start gap-2">
            <OtpInput
              value={code}
              onChange={setCode}
              disabled={verify.isPending}
              aria-label="Authentication code"
              autoFocus
              onComplete={(value: string) => verify.mutate(value)}
            />
          </div>
        ) : (
          <Field label="Backup code" htmlFor={backupId}>
            <Input
              id={backupId}
              inputSize="lg"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="one-time-code"
              spellCheck={false}
              className="font-mono tracking-[0.08em]"
              placeholder="xxxxx-xxxxx"
              autoFocus
            />
          </Field>
        )}
        <CheckboxField
          checked={trustDevice}
          onCheckedChange={(value) => setTrustDevice(value === true)}
          label="Trust this browser for 30 days"
          description="We won't ask for a code here again until then."
        />
        <Button
          type="submit"
          size="lg"
          block
          loading={verify.isPending}
          disabled={!code}
        >
          Verify
        </Button>
        <Button
          variant="link"
          className="justify-self-center text-[13px]"
          onClick={() => {
            verify.reset();
            setCode("");
            setMode(mode === "totp" ? "backup" : "totp");
          }}
        >
          {mode === "totp" ? (
            <>
              <KeyRound /> Use a backup code instead
            </>
          ) : (
            <>
              <Smartphone /> Use my authenticator app
            </>
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}
