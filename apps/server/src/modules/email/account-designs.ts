/*
 * Account mail in the editor (PRD 146, part C). Each kind opens on the
 * canvas as itself: its draft if an admin has one, else what sends now
 * turned into blocks (its design, the words an admin wrote, or its template
 * in code), with the action link's button and the message block locked.
 * The editor saves the draft as it goes; nothing sends from it until
 * Publish, which refuses a design without the parts its email needs and
 * adds a version of the kind that sends the design. Discard drops the
 * draft; Reset goes back to the template in code. Saves, publishes and
 * restores go into the email's history.
 */
import {
  type AccountEmailDesign,
  type AccountEmailSave,
  type AccountEmailSource,
  accountEmailSlots,
  type EmailBlock,
  type EmailKind,
  type EmailRendered,
  type EmailTree,
  type EmailVersionSnapshot,
  emailEnvelopeProblems,
  emailKey,
  emailKindLabels,
  emailTemplateVariables,
  emailTreeFromTemplateDoc,
  emailTreeFromTemplateHtml,
  emailTreeProblems,
  emailVariables,
} from "@repo/contracts";
import { type Database, eq, schema, sql } from "@repo/db";
import { renderEmail, sampleData, variableValues } from "@repo/emails";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import type { SendEmail } from "../auth/email.js";
import { ticketQrGif } from "../events/ticket-qr.js";
import { currentEmailDesign } from "./brand.js";
import type { EmailTemplates } from "./templates.js";
import type { EmailVersions } from "./versions.js";

const { emailAccountDrafts } = schema;

/** A draft's time when there's no draft yet: the editor's first save makes one. */
export const noAccountDraft = new Date(0).toISOString();

type Draft = { design: EmailTree; subject: string; preheader: string };

/**
 * The sample's blocks for the canvas. The sample ticket's QR code points at
 * a ticket that isn't there, so its image would never load: here it's the
 * code a ticket's email carries, made by the same function from the sample
 * ticket's page, inline. Previews and test sends keep the address, so the
 * email is measured and sent as a real one is.
 */
function canvasSampleBlocks(
  blocks: readonly EmailBlock[] | undefined,
  origin: string,
): EmailBlock[] | undefined {
  const site = origin.replace(/\/$/, "");
  return blocks?.map((block) => {
    if (block.type !== "image" || !block.src.startsWith(`${site}/`))
      return block;
    const token = /\/api\/tickets\/([^/]+)\/qr\.gif$/.exec(block.src)?.[1];
    if (!token) return block;
    const gif = ticketQrGif(`${site}/tickets/${token}`);
    return {
      ...block,
      src: `data:image/gif;base64,${Buffer.from(gif).toString("base64")}`,
    };
  });
}

const clash = () =>
  new HTTPException(409, {
    message:
      "This email changed elsewhere (an agent or another tab may have saved it). Load it again and redo the change.",
  });

export function createAccountDesigns(
  db: Database,
  env: Pick<Environment, "APP_NAME" | "APP_ORIGIN">,
  templates: EmailTemplates,
  versions: EmailVersions,
) {
  const site = { name: env.APP_NAME, origin: env.APP_ORIGIN };
  const keyOf = (kind: EmailKind) => emailKey("account", kind);

  async function draftRow(kind: EmailKind) {
    const [row] = await db
      .select()
      .from(emailAccountDrafts)
      .where(eq(emailAccountDrafts.kind, kind));
    return row ?? null;
  }

  /** What sends now, and the draft the canvas starts from without one. */
  async function live(kind: EmailKind) {
    const [latest, start] = await Promise.all([
      templates.latest(kind),
      templates.start(kind),
    ]);
    const edit = latest?.edit ?? null;
    const source: AccountEmailSource = edit?.design
      ? "design"
      : edit?.content
        ? "words"
        : "code";
    /** Made only when there's no draft: it turns the template into blocks. */
    const draft = (): Draft =>
      edit?.design
        ? {
            design: edit.design,
            subject: edit.subject,
            preheader: edit.preview,
          }
        : edit?.content
          ? {
              design: emailTreeFromTemplateDoc(edit.content),
              subject: edit.subject,
              preheader: edit.preview,
            }
          : {
              design: emailTreeFromTemplateHtml(start.html),
              subject: start.subject,
              preheader: start.preview,
            };
    return { latest, start, source, draft };
  }

  /** The draft as it is, or as it would start. */
  async function current(kind: EmailKind) {
    const row = await draftRow(kind);
    if (row)
      return {
        draft: {
          design: row.design as EmailTree,
          subject: row.subject,
          preheader: row.preheader,
        },
        updatedAt: row.updatedAt.toISOString(),
        saved: true,
      };
    const { draft } = await live(kind);
    return { draft: draft(), updatedAt: noAccountDraft, saved: false };
  }

  async function read(kind: EmailKind): Promise<AccountEmailDesign> {
    const [now, row] = await Promise.all([live(kind), draftRow(kind)]);
    const { allowed, required } = emailTemplateVariables[kind];
    const sample = sampleData(kind, site.origin);
    const values = variableValues(sample, site);
    return {
      kind,
      ...emailKindLabels[kind],
      variables: allowed.map((name) => ({
        name,
        label: emailVariables[name],
        required: required.includes(name),
      })),
      draft: row
        ? {
            design: row.design as EmailTree,
            subject: row.subject,
            preheader: row.preheader,
            updatedAt: row.updatedAt.toISOString(),
          }
        : { ...now.draft(), updatedAt: noAccountDraft },
      live: now.source,
      changed: !!row,
      footer: {
        reason: now.start.footer.reasonLink
          ? `${now.start.footer.reason} ${site.name}.`
          : now.start.footer.reason,
        links: now.start.footer.links.map((link) => ({
          href: "#",
          label: link.label,
        })),
      },
      sample: {
        values: Object.fromEntries(
          allowed.map((name) => [name, values[name] ?? ""]),
        ),
        // Its blocks too (a ticket's QR codes, "How was it?"), so the
        // message block draws them as the email does.
        message: {
          body: sample.body,
          html: sample.html,
          blocks: canvasSampleBlocks(sample.blocks, site.origin),
        },
      },
      publishedAt: now.latest?.createdAt ?? null,
      publishedBy: now.latest?.author ?? null,
    };
  }

  const snapshot = (draft: Draft): EmailVersionSnapshot => ({
    design: draft.design,
    subject: draft.subject,
    preheader: draft.preheader,
  });

  /**
   * Saves what changed into the draft. A save made on an older draft than
   * the one kept (another tab, an agent) is refused with 409.
   */
  async function save(
    kind: EmailKind,
    patch: AccountEmailSave,
    actorId: string,
    event: "saved" | "restored" = "saved",
  ) {
    const { draft, updatedAt } = await current(kind);
    if (patch.baseUpdatedAt !== updatedAt) throw clash();
    const next: Draft = {
      design: patch.design ?? draft.design,
      subject: patch.subject ?? draft.subject,
      preheader: patch.preheader ?? draft.preheader,
    };
    const at = new Date(
      Math.max(Date.now(), new Date(updatedAt).getTime() + 1),
    );
    const base = new Date(updatedAt);
    // Written only if the draft is still the one read: a race is a clash.
    const written =
      updatedAt === noAccountDraft
        ? await db
            .insert(emailAccountDrafts)
            .values({ kind, ...next, updatedBy: actorId, updatedAt: at })
            .onConflictDoNothing()
            .returning({ kind: emailAccountDrafts.kind })
        : await db
            .update(emailAccountDrafts)
            .set({ ...next, updatedBy: actorId, updatedAt: at })
            .where(
              sql`${emailAccountDrafts.kind} = ${kind} and ${emailAccountDrafts.updatedAt} = ${base.toISOString()}`,
            )
            .returning({ kind: emailAccountDrafts.kind });
    if (!written.length) throw clash();
    await versions.record(keyOf(kind), snapshot(next), actorId, event);
    return { updatedAt: at.toISOString() };
  }

  /**
   * What would stop the draft going out: its first error, in its subject
   * and preview text (a misspelt value) or its design; or null.
   */
  function refusal(draft: Draft, kind: EmailKind) {
    if (!draft.subject.trim()) return "Add a subject first.";
    const slots = accountEmailSlots(kind);
    const error = [
      ...emailEnvelopeProblems(draft, slots),
      ...emailTreeProblems(draft.design, slots),
    ].find((problem) => problem.level === "error");
    return error ? error.message : null;
  }

  /** Sends the draft from now on, kept as a version of the kind. */
  async function publish(kind: EmailKind, actorId: string) {
    const row = await draftRow(kind);
    if (!row)
      throw new HTTPException(400, {
        message: "There's nothing to publish: this is what sends now.",
      });
    const draft: Draft = {
      design: row.design as EmailTree,
      subject: row.subject,
      preheader: row.preheader,
    };
    const problem = refusal(draft, kind);
    if (problem) throw new HTTPException(400, { message: problem });
    // Taken only if it's still the draft read: a save landing meanwhile is
    // a clash, not a change dropped unpublished.
    const taken = await db
      .delete(emailAccountDrafts)
      .where(
        sql`${emailAccountDrafts.kind} = ${kind} and ${emailAccountDrafts.updatedAt} = ${row.updatedAt.toISOString()}`,
      )
      .returning({ kind: emailAccountDrafts.kind });
    if (!taken.length) throw clash();
    try {
      await templates.addVersion(
        kind,
        {
          subject: draft.subject.trim(),
          preview: draft.preheader.trim(),
          content: null,
          design: draft.design,
        },
        actorId,
      );
    } catch (error) {
      // Not published: the draft goes back as it was.
      await db.insert(emailAccountDrafts).values(row).onConflictDoNothing();
      throw error;
    }
    await versions.record(keyOf(kind), snapshot(draft), actorId, "published");
    return read(kind);
  }

  /** Drops the draft: the canvas shows what sends now. */
  async function discard(kind: EmailKind) {
    await db
      .delete(emailAccountDrafts)
      .where(eq(emailAccountDrafts.kind, kind));
    return read(kind);
  }

  /** Back to the template in code, the draft dropped with it. */
  async function reset(kind: EmailKind, actorId: string) {
    await templates.reset(kind, actorId);
    return discard(kind);
  }

  /**
   * The sample values, an event's email's fields the canvas's previewed
   * event's when it sends them (PRD 155, part E).
   */
  const sampleOf = (kind: EmailKind, fields?: Record<string, string>) => {
    const sample = sampleData(kind, site.origin);
    return fields && sample.fields ? { ...sample, fields } : sample;
  };

  /** A draft drawn as it would arrive, with sample values. */
  async function preview(
    kind: EmailKind,
    draft: Draft & { fields?: Record<string, string> },
  ): Promise<EmailRendered> {
    const email = await renderEmail(
      kind,
      sampleOf(kind, draft.fields),
      { ...site, design: await currentEmailDesign() },
      {
        subject: draft.subject,
        preview: draft.preheader,
        content: null,
        design: draft.design,
      },
    );
    return {
      subject: email.subject,
      html: email.html,
      bytes: Buffer.byteLength(email.html),
    };
  }

  /** The draft, as it is, to one address with sample values. */
  async function test(
    kind: EmailKind,
    to: string,
    send: SendEmail,
    fields?: Record<string, string>,
  ) {
    const { draft } = await current(kind);
    const problem = refusal(draft, kind);
    if (problem) throw new HTTPException(400, { message: problem });
    await send(
      { kind, email: to, ...sampleOf(kind, fields) },
      {
        edit: {
          subject: draft.subject,
          preview: draft.preheader,
          content: null,
          design: draft.design,
        },
      },
    );
  }

  return {
    read,
    current,
    save,
    publish,
    discard,
    reset,
    preview,
    test,
    refusal,
  };
}

export type AccountDesigns = ReturnType<typeof createAccountDesigns>;
