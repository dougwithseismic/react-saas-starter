/*
 * Every email built on the canvas, by its key (PRD 146, part C): a
 * campaign or post, a saved template, an automation's email, an account
 * email. One way to read one, change its blocks, subject line and preview
 * text, draw a copy and send a test, whatever kind it is, for the email's
 * history, its share-a-draft links and the agent tools. Each kind keeps
 * its own rules: a post that's scheduled or sent, or an automation that's
 * on, can't change, and an account email changes only its draft.
 */
import {
  accountEmailSlots,
  type EditableEmail,
  type EmailKind,
  type EmailTree,
  type EmailTreeSlots,
  type EmailVersionEvent,
  type EmailVersionSnapshot,
  emailKey,
  emailKindLabels,
  emailKinds,
  type Flow,
  type FlowStep,
  flowAllSteps,
  flowPlaces,
  parseEmailKey,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import type { SendEmail } from "../auth/email.js";
import type { AutomationFlows } from "../automations/flows.js";
import type { Newsletter } from "../newsletter/index.js";
import type { AccountDesigns } from "./account-designs.js";
import type { EmailLibrary } from "./library.js";
import type { EmailVersions } from "./versions.js";

export type EmailActor = {
  id: string;
  name: string;
  email: string;
  agent?: boolean;
};

export type EmailPatch = {
  design?: EmailTree;
  subject?: string;
  preheader?: string;
};

/** An email opened by its key: what it is now, and what can be done to it. */
export type OpenEmail = EditableEmail & {
  /** Its editor in the admin. */
  link: string;
  /** The slots an account email must keep; none for the rest. */
  slots?: EmailTreeSlots;
  /** Draws a copy (now, or one from its history) as it would arrive. */
  render(
    copy: EmailVersionSnapshot,
  ): Promise<{ subject: string; html: string }>;
  /**
   * Saves a change: refused when it's read-only, or (given the time it was
   * read) when it changed since. Answers its new time.
   */
  write(
    patch: EmailPatch,
    actor: EmailActor,
    baseUpdatedAt?: string,
    event?: EmailVersionEvent,
  ): Promise<{ updatedAt: string }>;
  /** Sends it, as saved, to the actor; null when its kind doesn't send. */
  test: ((actor: EmailActor) => Promise<{ sentTo: string[] }>) | null;
};

export type EmailDesignsDeps = {
  newsletter: Pick<Newsletter, "posts" | "sending">;
  library: EmailLibrary;
  flows: AutomationFlows;
  accounts: AccountDesigns;
  versions: EmailVersions;
  send: SendEmail;
};

const notFound = () =>
  new HTTPException(404, { message: "There's no such email" });
const readOnlyRefusal = (why: string) =>
  new HTTPException(400, { message: why });
const changed = () =>
  new HTTPException(409, {
    message:
      "Someone saved this email since you read it. Read it again and redo the change.",
    cause: { code: "CONFLICT" },
  });

const replaceStep = (
  steps: readonly FlowStep[],
  stepId: string,
  change: (step: Extract<FlowStep, { type: "email" }>) => FlowStep,
): FlowStep[] =>
  steps.map((step) => {
    if (step.id === stepId && step.type === "email") return change(step);
    if (step.type === "branch")
      return {
        ...step,
        yes: replaceStep(step.yes, stepId, change) as typeof step.yes,
        no: replaceStep(step.no, stepId, change) as typeof step.no,
      };
    return step;
  });

const flowInput = (flow: Flow, steps: FlowStep[]) => ({
  name: flow.name,
  description: flow.description,
  trigger: flow.trigger,
  conditions: flow.conditions,
  steps,
  repeat: flow.repeat,
});

export function createEmailDesigns(deps: EmailDesignsDeps) {
  const { newsletter, library, flows, accounts, versions, send } = deps;
  const { posts, sending } = newsletter;

  async function post(id: string): Promise<OpenEmail> {
    const found = await posts.post(id);
    const key = emailKey("post", id);
    const campaign = found.kind === "campaign";
    return {
      key,
      name: found.title,
      design: (found.design as EmailTree | null) ?? null,
      subject: found.subject,
      preheader: found.preheader,
      updatedAt: found.updatedAt,
      // As the editor has it: a scheduled or sent post keeps its email; a
      // published one that was never emailed can still change (on the web).
      readOnly:
        found.status === "scheduled"
          ? "It's scheduled, so its email can't change. Unschedule it to edit."
          : found.send
            ? "It's been sent, so its email stays as it went."
            : null,
      link: campaign
        ? `/admin/email/campaigns/${id}`
        : `/admin/newsletter/${id}/design`,
      async render(copy) {
        const { html } = await sending.previewHtml(
          {
            slug: found.slug,
            subject: copy.subject.trim() || found.title,
            preheader: copy.preheader,
            title: found.title,
            subtitle: found.subtitle,
            cover: found.cover,
            body: found.body,
            paidBody: found.paidBody,
            access: found.access,
            authors: [],
            webPath: null,
            ...(campaign && { campaign: true }),
            design: copy.design as EmailTree | null,
          },
          "full",
        );
        return { subject: copy.subject.trim() || found.title, html };
      },
      async write(patch, actor, baseUpdatedAt, event = "saved") {
        const saved = await posts.update(
          actor.id,
          id,
          { ...patch, ...(baseUpdatedAt && { baseUpdatedAt }) },
          { agent: !!actor.agent },
        );
        await versions.record(key, copyOf(saved), actor.id, event);
        return { updatedAt: saved.updatedAt };
      },
      test: async (actor) => {
        const result = await sending.testSend(id, actor.email);
        return { sentTo: result.sentTo };
      },
    };
  }

  async function template(id: string): Promise<OpenEmail> {
    const found = (await library.list()).saved.find((each) => each.id === id);
    if (!found) throw notFound();
    const key = emailKey("template", id);
    return {
      key,
      name: found.name,
      design: found.design,
      subject: found.subject,
      preheader: found.preheader,
      updatedAt: found.updatedAt,
      readOnly: null,
      link: `/admin/email/library/${id}`,
      async render(copy) {
        const rendered = await library.draw({
          subject: copy.subject,
          preheader: copy.preheader,
          body: found.body,
          design: copy.design as EmailTree | null,
        });
        return { subject: rendered.subject, html: rendered.html };
      },
      async write(patch, actor, baseUpdatedAt, event = "saved") {
        if (baseUpdatedAt && baseUpdatedAt !== found.updatedAt) throw changed();
        const saved = await library.update(actor.id, id, {
          name: found.name,
          subject: patch.subject ?? found.subject,
          preheader: patch.preheader ?? found.preheader,
          body: found.body,
          design: patch.design ?? found.design,
        });
        await versions.record(key, copyOf(saved), actor.id, event);
        return { updatedAt: saved.updatedAt };
      },
      test: null,
    };
  }

  async function automation(
    flowId: string,
    stepId: string,
  ): Promise<OpenEmail> {
    const { flow } = await flows.detail(flowId);
    const step = flowAllSteps(flow.steps).find(
      (each) => each.id === stepId && each.type === "email",
    );
    if (step?.type !== "email") throw notFound();
    const key = emailKey("automation", flowId, stepId);
    const place = flowPlaces(flow.steps).get(stepId)?.name ?? "Email";
    return {
      key,
      name: `${place} of ${flow.name}`,
      design: step.design ?? null,
      subject: step.subject,
      preheader: step.preheader,
      updatedAt: flow.updatedAt,
      readOnly:
        flow.status === "on"
          ? "The automation is on, so its emails can't change. Turn it off to edit."
          : null,
      link: `/admin/automations/people/${flowId}/emails/${stepId}`,
      async render(copy) {
        const { html } = await flows.preview(
          {
            subject: copy.subject,
            preheader: copy.preheader,
            body: step.body,
            design: copy.design as EmailTree | null,
          },
          { email: "you@example.com", name: "Sam" },
        );
        return { subject: copy.subject, html };
      },
      async write(patch, actor, baseUpdatedAt, event = "saved") {
        const saved = await flows.update(
          { id: actor.id, agent: !!actor.agent },
          flowId,
          flowInput(
            flow,
            replaceStep(flow.steps, stepId, (current) => ({
              ...current,
              ...patch,
            })),
          ),
          { baseUpdatedAt: baseUpdatedAt ?? flow.updatedAt },
        );
        const now = flowAllSteps(saved.steps).find(
          (each) => each.id === stepId,
        );
        if (now?.type === "email")
          await versions.record(
            key,
            {
              design: (now.design as EmailTree | null) ?? null,
              subject: now.subject,
              preheader: now.preheader,
            },
            actor.id,
            event,
          );
        return { updatedAt: saved.updatedAt };
      },
      test: async (actor) => {
        const result = await flows.test(flowId, stepId, {
          email: actor.email,
          name: actor.name,
        });
        return { sentTo: [result.sentTo] };
      },
    };
  }

  async function account(kind: EmailKind): Promise<OpenEmail> {
    const { draft, updatedAt } = await accounts.current(kind);
    return {
      key: emailKey("account", kind),
      name: emailKindLabels[kind].label,
      design: draft.design,
      subject: draft.subject,
      preheader: draft.preheader,
      updatedAt,
      readOnly: null,
      link: `/admin/email/templates/${kind}`,
      slots: accountEmailSlots(kind),
      async render(copy) {
        const rendered = await accounts.preview(kind, {
          design: copy.design as EmailTree,
          subject: copy.subject,
          preheader: copy.preheader,
        });
        return { subject: rendered.subject, html: rendered.html };
      },
      async write(patch, actor, baseUpdatedAt, event = "saved") {
        return accounts.save(
          kind,
          { ...patch, baseUpdatedAt: baseUpdatedAt ?? updatedAt },
          actor.id,
          event === "restored" ? "restored" : "saved",
        );
      },
      test: async (actor) => {
        await accounts.test(kind, actor.email, send);
        return { sentTo: [actor.email] };
      },
    };
  }

  /** An email by its key; 404 when there's no such email. */
  async function open(key: string): Promise<OpenEmail> {
    const parsed = parseEmailKey(key);
    if (!parsed) throw notFound();
    const [first = "", second = ""] = parsed.ids;
    try {
      switch (parsed.kind) {
        case "post":
          return await post(first);
        case "template":
          return await template(first);
        case "automation":
          return await automation(first, second);
        case "account":
          if (!(emailKinds as readonly string[]).includes(first))
            throw notFound();
          return await account(first as EmailKind);
      }
    } catch (error) {
      // Each kind's own "no such thing" reads as no such email.
      if (error instanceof HTTPException && error.status === 404)
        throw notFound();
      throw error;
    }
  }

  /**
   * Writes a change to an email, refusing a read-only one first, so the
   * caller learns why in the email's own words.
   */
  async function write(
    key: string,
    patch: EmailPatch,
    actor: EmailActor,
    baseUpdatedAt?: string,
    event?: EmailVersionEvent,
  ) {
    const email = await open(key);
    if (email.readOnly) throw readOnlyRefusal(email.readOnly);
    return email.write(patch, actor, baseUpdatedAt, event);
  }

  /** The emails an agent can open: drafts first, newest first. */
  async function list() {
    const [drafts, saved, everyFlow] = await Promise.all([
      posts.list({ status: "draft", page: 1 }),
      library.list(),
      flows.list(),
    ]);
    const withEmails = await Promise.all(
      everyFlow.flows
        .filter((flow) => flow.emails > 0)
        .map((flow) => flows.detail(flow.id)),
    );
    return [
      ...emailKinds.map((kind) => ({
        key: emailKey("account", kind),
        kind: "account" as const,
        name: emailKindLabels[kind].label,
      })),
      ...drafts.posts.map((each) => ({
        key: emailKey("post", each.id),
        kind: "post" as const,
        name: each.title,
      })),
      ...saved.saved.map((each) => ({
        key: emailKey("template", each.id),
        kind: "template" as const,
        name: each.name,
      })),
      ...withEmails.flatMap(({ flow }) =>
        flowAllSteps(flow.steps)
          .filter((step) => step.type === "email")
          .map((step) => ({
            key: emailKey("automation", flow.id, step.id),
            kind: "automation" as const,
            name: `${flowPlaces(flow.steps).get(step.id)?.name ?? "Email"} of ${flow.name}`,
          })),
      ),
    ];
  }

  return { open, write, list };
}

/** A saved post's or template's email as a version copies it. */
function copyOf(value: {
  design?: unknown;
  subject: string;
  preheader: string;
}): EmailVersionSnapshot {
  return {
    design: (value.design as EmailTree | null) ?? null,
    subject: value.subject,
    preheader: value.preheader,
  };
}

export type EmailDesigns = ReturnType<typeof createEmailDesigns>;
