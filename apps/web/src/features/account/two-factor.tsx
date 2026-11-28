import {
  Alert,
  Button,
  CheckboxField,
  CopyField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  OtpInput,
  PasswordInput,
  Steps,
  toast,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { Copy, Download } from "lucide-react";
import { useId, useState } from "react";
import QRCode from "react-qr-code";
import { analytics } from "../../lib/analytics";
import { authClient, unwrap } from "../../lib/auth-client";
import { friendlyAuthError } from "../auth/errors";

/** Backup codes, with copy and download so they actually get saved. */
export function BackupCodes({ codes }: { codes: string[] }) {
  const text = codes.join("\n");
  return (
    <div className="grid gap-3">
      <ol className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg bg-(--fr-input) p-4 font-mono text-[12px] text-foreground">
        {codes.map((code) => (
          <li key={code} className="select-all tracking-[0.06em]">
            {code}
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            toast.success("Backup codes copied");
          }}
        >
          <Copy /> Copy
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([`${text}\n`], { type: "text/plain" }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = `${window.location.hostname}-backup-codes.txt`;
            link.click();
            URL.revokeObjectURL(url);
          }}
        >
          <Download /> Download
        </Button>
      </div>
    </div>
  );
}

function secretFrom(uri: string) {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

/**
 * Turning on two-factor in three steps: confirm the password, scan the code
 * and prove it works, then save the backup codes. Two-factor only switches
 * on once a code from the app checks out, so a botched scan can't lock
 * anyone out.
 */
export function EnableTwoFactorDialog({
  open,
  onOpenChange,
  onEnabled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEnabled: () => void;
}) {
  const passwordId = useId();
  const [step, setStep] = useState(0);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [saved, setSaved] = useState(false);
  const [setup, setSetup] = useState<{
    totpURI: string;
    backupCodes: string[];
  } | null>(null);
  const start = useMutation({
    mutationFn: async () =>
      unwrap(await authClient.twoFactor.enable({ password })),
    onSuccess: (data) => {
      if (!data || !("totpURI" in data)) return;
      setSetup({ totpURI: data.totpURI, backupCodes: data.backupCodes });
      setPassword("");
      setStep(1);
    },
  });
  const verify = useMutation({
    mutationFn: async (value: string) =>
      unwrap(await authClient.twoFactor.verifyTotp({ code: value })),
    onSuccess: () => {
      analytics.track("two_factor_enabled");
      setStep(2);
    },
    onError: () => setCode(""),
  });
  function close(next: boolean) {
    if (next) return onOpenChange(true);
    // Closing after the code checked out still counts as enabled.
    if (step === 2) onEnabled();
    setStep(0);
    setPassword("");
    setCode("");
    setSaved(false);
    setSetup(null);
    start.reset();
    verify.reset();
    onOpenChange(false);
  }
  const error = start.error ?? verify.error;
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-110">
        <div className="grid gap-5">
          <Steps steps={["Confirm", "Scan", "Save codes"]} current={step} />
          {error && <Alert tone="danger">{friendlyAuthError(error)}</Alert>}
          {step === 0 && (
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (password) start.mutate();
              }}
            >
              <div className="grid gap-1">
                <DialogTitle>Turn on two-factor authentication</DialogTitle>
                <DialogDescription>
                  You'll enter a code from an authenticator app (1Password,
                  Google Authenticator, Authy) when you sign in with your
                  password. Confirm your password to start.
                </DialogDescription>
              </div>
              <Field label="Current password" htmlFor={passwordId}>
                <PasswordInput
                  id={passwordId}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  autoFocus
                />
              </Field>
              <DialogFooter>
                <Button
                  type="submit"
                  loading={start.isPending}
                  disabled={!password}
                >
                  Continue
                </Button>
              </DialogFooter>
            </form>
          )}
          {step === 1 && setup && (
            <div className="grid gap-4">
              <div className="grid gap-1">
                <DialogTitle>Scan with your authenticator app</DialogTitle>
                <DialogDescription>
                  Scan the code, then enter the 6-digit code the app shows to
                  finish.
                </DialogDescription>
              </div>
              <div className="grid items-center gap-4 sm:grid-cols-[auto_1fr]">
                <div className="justify-self-center rounded-xl bg-white p-3 shadow-card">
                  <QRCode
                    value={setup.totpURI}
                    size={148}
                    aria-label="Two-factor setup code"
                  />
                </div>
                <div className="grid gap-1.5">
                  <p className="text-muted-foreground leading-[1.5]">
                    Can't scan? Enter this key instead:
                  </p>
                  <CopyField
                    value={secretFrom(setup.totpURI)}
                    aria-label="Setup key"
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <span className="font-[550] text-foreground">
                  Code from your app
                </span>
                <OtpInput
                  value={code}
                  onChange={setCode}
                  disabled={verify.isPending}
                  aria-label="Code from your authenticator app"
                  onComplete={(value: string) => verify.mutate(value)}
                />
              </div>
              <DialogFooter>
                <Button
                  loading={verify.isPending}
                  disabled={code.length < 6}
                  onClick={() => verify.mutate(code)}
                >
                  Verify
                </Button>
              </DialogFooter>
            </div>
          )}
          {step === 2 && setup && (
            <div className="grid gap-4">
              <div className="grid gap-1">
                <DialogTitle>Save your backup codes</DialogTitle>
                <DialogDescription>
                  If you lose your phone, each code gets you in once. Keep them
                  somewhere safe, like a password manager. We won't show them
                  again.
                </DialogDescription>
              </div>
              <BackupCodes codes={setup.backupCodes} />
              <CheckboxField
                checked={saved}
                onCheckedChange={(value) => setSaved(value === true)}
                label="I've saved my backup codes"
              />
              <DialogFooter>
                <Button disabled={!saved} onClick={() => close(false)}>
                  Done
                </Button>
              </DialogFooter>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
