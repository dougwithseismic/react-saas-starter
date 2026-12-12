/*
 * Cancel-save & pause subscription dialog (PRD 165).
 * Step 1 collects why the workspace is thinking of cancelling; Step 2 offers
 * a 1-month billing pause before opening Stripe's cancellation flow.
 */
import {
  type CancelReason,
  cancelReasonLabels,
  cancelReasons,
  type RetentionAction,
  retentionActionResultSchema,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Feedback,
  Field,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PauseCircle } from "lucide-react";
import { useState } from "react";
import { post } from "../../lib/api";
import { isSafeCheckoutUrl } from "../store/cart/stripe-form";
import { billingKey, billingPath } from "./queries";

export function CancelSaveDialog({
  organizationId,
  planName,
  disabled = false,
}: {
  organizationId: string;
  planName: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"reason" | "offer">("reason");
  const [reason, setReason] = useState<CancelReason>("too_expensive");
  const [comment, setComment] = useState("");
  const queryClient = useQueryClient();

  const act = useMutation({
    mutationFn: (action: RetentionAction) =>
      post(
        `${billingPath(organizationId)}/retention`,
        retentionActionResultSchema,
        {
          reason,
          ...(comment.trim() ? { comment: comment.trim() } : {}),
          action,
        },
      ),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({
        queryKey: billingKey(organizationId),
      });
      if (
        result.outcome === "proceeded_to_cancel" &&
        isSafeCheckoutUrl(result.portalUrl)
      ) {
        window.location.assign(result.portalUrl);
        return;
      }
      setOpen(false);
      setStep("reason");
      setComment("");
      if (result.outcome === "paused") {
        toast.success(
          "Your subscription is paused for 30 days. Your billing provider will confirm shortly.",
        );
      } else if (result.outcome === "kept") {
        toast.success(`Glad you're staying on ${planName}.`);
      } else {
        toast.message(
          "Use Manage billing to complete cancelling your subscription.",
        );
      }
    },
  });

  const resetAndToggle = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setStep("reason");
      act.reset();
    }
  };

  return (
    <Dialog open={open} onOpenChange={resetAndToggle}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" disabled={disabled}>
          Cancel or pause
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-[520px]">
        {step === "reason" ? (
          <>
            <div className="grid gap-1.5">
              <DialogTitle>Before you cancel {planName}</DialogTitle>
              <DialogDescription>
                Tell us what isn't working — it takes ten seconds and helps us
                improve the product.
              </DialogDescription>
            </div>
            <div className="grid gap-3 py-2">
              <fieldset className="grid gap-2">
                <legend className="sr-only">Cancellation reason</legend>
                {cancelReasons.map((id) => (
                  <label
                    key={id}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-(--fr-card-border) px-3 py-2 text-[13px] hover:bg-(--fr-input)"
                  >
                    <input
                      type="radio"
                      name="cancel-reason"
                      value={id}
                      checked={reason === id}
                      onChange={() => setReason(id)}
                    />
                    <span className="text-foreground">
                      {cancelReasonLabels[id]}
                    </span>
                  </label>
                ))}
              </fieldset>
              <Field label="Anything else we should know? (optional)">
                <Textarea
                  rows={3}
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder="Share any missing feature, bug, or pricing note…"
                  maxLength={1000}
                />
              </Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => resetAndToggle(false)}>
                Keep {planName}
              </Button>
              <Button onClick={() => setStep("offer")}>Continue</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="grid gap-1.5">
              <DialogTitle className="flex items-center gap-2">
                <PauseCircle aria-hidden className="size-4 text-tint" />
                Pause billing for 1 month instead?
              </DialogTitle>
              <DialogDescription>
                Take a 30-day break without losing your workspace setup or data.
                We'll skip your next invoice and automatically resume billing
                after 30 days.
              </DialogDescription>
            </div>
            <Feedback error={act.error?.message} />
            <div className="rounded-lg border border-(--fr-card-border) bg-(--fr-input) p-3 text-[13px] text-(--fr-text-muted)">
              <p className="font-medium text-foreground">
                Selected reason: {cancelReasonLabels[reason]}
              </p>
              <p className="mt-1">
                If you still want to cancel completely, we'll open your billing
                portal so you can finish cancelling. Your {planName} access
                stays active until the end of your current period.
              </p>
            </div>
            <DialogFooter className="flex-wrap gap-2">
              <Button
                variant="ghost"
                disabled={act.isPending}
                onClick={() => act.mutate("cancel")}
              >
                Continue to cancel
              </Button>
              <Button
                variant="secondary"
                disabled={act.isPending}
                onClick={() => act.mutate("keep")}
              >
                Keep my plan
              </Button>
              <Button
                loading={act.isPending}
                onClick={() => act.mutate("pause")}
              >
                Pause for 1 month
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
