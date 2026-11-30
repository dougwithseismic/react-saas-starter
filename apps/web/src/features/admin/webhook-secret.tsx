/*
 * A webhook's signing secret, shown once after it's made or rolled. Shared by
 * Admin → Integrations and a form's Connect tab.
 */
import { Alert, Button, DialogFooter } from "@repo/ui";
import { CopyBlock } from "../account/tokens";

/** The signing secret, shown once. */
export function SecretReveal({
  secret,
  rolled,
  onDone,
}: {
  secret: string;
  rolled?: boolean;
  onDone: () => void;
}) {
  return (
    <section aria-label="Signing secret" className="grid gap-3">
      <Alert tone="success" title="Copy the signing secret now">
        {rolled
          ? "The old secret has stopped working. "
          : "Deliveries are signed with it. "}
        This is the only time it's shown; if you lose it, roll a new one.
      </Alert>
      <CopyBlock value={secret} label="Copy the signing secret" />
      <p className="text-(--fr-text-muted) leading-[1.6]">
        Each POST carries an <code>X-Webhook-Signature</code> header,{" "}
        <code>t=…,v1=…</code>: an HMAC-SHA256 of <code>t.body</code> with this
        secret. Zapier and Make can skip the check; your own server should make
        it.
      </p>
      <DialogFooter>
        <Button onClick={onDone}>I've copied it</Button>
      </DialogFooter>
    </section>
  );
}
