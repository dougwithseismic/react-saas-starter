/*
 * Admin → Emails as one list (PRD 146, part B): every email, and each drawn
 * as it arrives. Previews sit under the catalog's key, so a design change
 * (`refreshEmailRenders`) redraws them, and a few draw at a time however
 * many cards come into view at once.
 */
import {
  type EmailListItem,
  type EmailListRef,
  emailListSchema,
  emailRenderedSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { frameLoads } from "../../design/frames";
import { emailKey } from "../queries";

export const emailListApi = "/api/admin/email/list";

export const emailListOptions = queryOptions({
  queryKey: [...emailKey, "list"],
  queryFn: ({ signal }) => api(emailListApi, emailListSchema, signal),
  // Read again on every visit: its emails change in their own editors.
  staleTime: 0,
});

/**
 * Runs `task` in one of the four turns every drawn frame shares
 * (`frameLoads`); gives the turn up when it ends or is called off.
 */
function inTurn<T>(task: () => Promise<T>, signal?: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    let done = () => {};
    signal?.addEventListener(
      "abort",
      () => {
        done();
        reject(signal.reason);
      },
      { once: true },
    );
    done = frameLoads(() => {
      task()
        .then(resolve, reject)
        .finally(() => done());
    });
  });
}

/** One email as it arrives, redrawn when it changes. */
export const emailListPreviewOptions = (email: EmailListItem) =>
  queryOptions({
    queryKey: [...emailKey, "catalog", "list", email.id, email.updatedAt ?? ""],
    queryFn: ({ signal }) =>
      inTurn(
        () =>
          api(
            `${emailListApi}/${encodeURIComponent(email.id)}/preview`,
            emailRenderedSchema,
            signal,
          ),
        signal,
      ),
    staleTime: 60_000,
  });

/**
 * Where an email is edited: its own editor, or the page that owns it. A
 * campaign, a template and an automation's email open in the email builder
 * (PRD 146, part A).
 */
export function emailHref(ref: EmailListRef) {
  const id = (value: string) => encodeURIComponent(value);
  switch (ref.kind) {
    case "account":
      return `/admin/email/templates/${ref.emailKind}`;
    case "report":
      return `/admin/automations?recipe=${ref.id.slice("reports.".length)}`;
    case "post":
      return `/admin/newsletter/${id(ref.postId)}`;
    case "welcome":
      return `/admin/newsletter/grow?email=${ref.welcomeId}`;
    case "campaign":
      return `/admin/email/campaigns/${id(ref.campaignId)}`;
    case "flow":
      return `/admin/automations/people/${id(ref.flowId)}/emails/${id(ref.stepId)}`;
    case "starter":
      return `/admin/email/library/${id(ref.key)}`;
    case "saved":
      return `/admin/email/library/${id(ref.templateId)}`;
  }
}

/** What opening it does, for screen readers and the row's menu. */
export const openLabels: Record<EmailListRef["kind"], string> = {
  account: "Edit the words",
  report: "Open the recipe",
  post: "Open the post",
  welcome: "Open welcome emails",
  campaign: "Open the campaign",
  flow: "Open the email",
  starter: "Open the template",
  saved: "Open the template",
};
