/*
 * A new campaign (PRD 145, part C): its name, the segment it goes to and
 * the template it starts from. It starts as a draft and opens in the
 * editor, which shows who it reaches before it goes. Admin → Emails starts
 * one from its New menu (PRD 146, part B).
 */
import {
  adminPostSchema,
  type CampaignCreate,
  newsletterLimits,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  toast,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { refreshNewsletter } from "../../newsletter/queries";
import { type ChosenTemplate, TemplateChooser } from "../templates";
import { campaignsApi } from "./queries";
import { CampaignSegmentField } from "./reach";

/** A new campaign: its name, the segment it goes to and what it starts from. */
export function NewCampaignDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const id = useId();
  const [title, setTitle] = useState("");
  const [segmentId, setSegmentId] = useState<string | null>(null);
  const [start, setStart] = useState<ChosenTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => {
      const input: CampaignCreate = {
        title: title.trim(),
        segmentId,
        start: start
          ? {
              subject: start.subject,
              preheader: start.preheader,
              body: start.body,
              // A template built with blocks starts it with them (PRD 146).
              design: start.design ?? null,
            }
          : undefined,
      };
      return post(campaignsApi, adminPostSchema, input);
    },
    onSuccess: (created) => {
      refreshNewsletter();
      reset(false);
      void navigate({
        to: "/admin/email/campaigns/$campaignId",
        params: { campaignId: created.id },
      });
    },
    onError: (failure) => {
      if (failure instanceof ApiError && failure.status < 500)
        setError(failure.message);
      else toast.error(failure.message);
    },
  });
  const reset = (next: boolean) => {
    if (!next) {
      setTitle("");
      setSegmentId(null);
      setStart(null);
      setError(null);
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent className="w-[min(760px,calc(100%-32px))]">
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim()) return setError("Name the campaign");
            create.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New campaign</DialogTitle>
            <DialogDescription>
              One email to a segment of people, now or at a time you pick. It
              starts as a draft: nothing is sent until you send it.
            </DialogDescription>
          </div>
          <Field
            label="Name"
            htmlFor={id}
            error={error}
            hint="For you; the email's subject is set in the editor."
          >
            <Input
              id={id}
              autoFocus
              maxLength={newsletterLimits.title}
              value={title}
              aria-invalid={!!error || undefined}
              onChange={(event) => {
                setTitle(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <CampaignSegmentField value={segmentId} onChange={setSegmentId} />
          <div className="grid gap-2">
            <p className="font-[550] text-foreground">Start from</p>
            {open && (
              <TemplateChooser value={start?.id ?? null} onChange={setStart} />
            )}
          </div>
          <DialogFooter>
            <Button
              variant="secondary"
              type="button"
              onClick={() => reset(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create campaign
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
