import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  PasswordInput,
  toast,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { analytics } from "../../lib/analytics";
import { publishAuthChange } from "../../lib/auth-events";
import { friendlyAuthError } from "../auth/errors";

/**
 * A mutation for account settings: a toast when it lands, a friendly toast
 * when it doesn't, and fresh session data everywhere (other tabs included).
 */
export function useAccountAction<TInput = void, TResult = unknown>(
  run: (input: TInput) => Promise<TResult>,
  {
    success,
    onSuccess,
  }: {
    success?: string | ((result: TResult) => string);
    onSuccess?: (result: TResult) => void | Promise<void>;
  } = {},
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: async (result) => {
      analytics.track("account_action_completed");
      publishAuthChange();
      await client.invalidateQueries();
      if (success)
        toast.success(
          typeof success === "function" ? success(result) : success,
        );
      await onSuccess?.(result);
    },
    onError: (error) => toast.error(friendlyAuthError(error)),
  });
}

/** Asks for the current password before a sensitive change. */
export function PasswordPrompt({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  tone = "primary",
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  tone?: "primary" | "danger";
  onConfirm: (password: string) => Promise<unknown>;
  children?: ReactNode;
}) {
  const id = useId();
  const [password, setPassword] = useState("");
  const confirm = useMutation({
    mutationFn: () => onConfirm(password),
    onSuccess: () => {
      setPassword("");
      onOpenChange(false);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setPassword("");
          confirm.reset();
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-100">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (password) confirm.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
          {confirm.error && (
            <Alert tone="danger">{friendlyAuthError(confirm.error)}</Alert>
          )}
          {children}
          <Field label="Current password" htmlFor={id}>
            <PasswordInput
              id={id}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              autoFocus
            />
          </Field>
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={tone === "danger" ? "danger-solid" : "primary"}
              loading={confirm.isPending}
              disabled={!password}
            >
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Chrome on macOS" from a user agent string; good enough for a list. */
export function describeDevice(userAgent: string | null | undefined) {
  if (!userAgent) return { name: "Unknown device", mobile: false };
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /OPR\/|Opera/.test(userAgent)
      ? "Opera"
      : /Firefox\//.test(userAgent)
        ? "Firefox"
        : /Chrome\//.test(userAgent)
          ? "Chrome"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : /node|undici|curl/i.test(userAgent)
              ? "Script"
              : "Browser";
  const os = /iPhone|iPad|iPod/.test(userAgent)
    ? "iOS"
    : /Android/.test(userAgent)
      ? "Android"
      : /Mac OS X|Macintosh/.test(userAgent)
        ? "macOS"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null;
  return {
    name: os ? `${browser} on ${os}` : browser,
    mobile: /iPhone|Android.*Mobile|iPod/.test(userAgent),
  };
}

export function relativeTime(date: Date | string) {
  const seconds = (new Date(date).getTime() - Date.now()) / 1000;
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of units)
    if (Math.abs(seconds) >= size)
      return format.format(Math.round(seconds / size), unit);
  return "just now";
}
