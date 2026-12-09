import { Banner, Button, toast } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { authClient, unwrap } from "../../lib/auth-client";
import { friendlyAuthError } from "../auth/errors";
import { sessionOptions } from "../auth/queries";

function minutesLeft(expiresAt: Date | string, now: number) {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 60_000));
}

/**
 * Shown on every page while an admin is acting as someone: who, for how
 * much longer, and the way back. Stopping reloads the app so nothing of the
 * other person's data stays in memory.
 */
export function ImpersonationBanner() {
  // The router's root reads the session and mounts this once it shows an
  // impersonation: no second read as it mounts.
  const session = useQuery({ ...sessionOptions, refetchOnMount: false });
  const [now, setNow] = useState(() => Date.now());
  const impersonating = Boolean(session.data?.session.impersonatedBy);
  useEffect(() => {
    if (!impersonating) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [impersonating]);
  const stop = useMutation({
    mutationFn: async () => unwrap(await authClient.admin.stopImpersonating()),
    onSuccess: () => {
      const id = session.data?.user.id ?? "";
      window.location.assign(`/admin/users?selected=${encodeURIComponent(id)}`);
    },
    onError: (error) => toast.error(friendlyAuthError(error)),
  });
  if (!session.data || !impersonating) return null;
  const { user } = session.data;
  const left = minutesLeft(session.data.session.expiresAt, now);
  return (
    <Banner
      tone="warning"
      action={
        <Button
          size="sm"
          variant="outline"
          loading={stop.isPending}
          onClick={() => stop.mutate()}
        >
          Stop impersonating
        </Button>
      }
    >
      You're acting as <strong className="font-[550]">{user.name}</strong> (
      {user.email}). Changes are recorded under your name.{" "}
      {left > 0 ? `${left} min left.` : "Time's up."}
    </Banner>
  );
}
