/*
 * Account emails edited in the admin (PRD 116, part B). Every save is a new
 * version of its kind; the latest is what sends, and a Reset is a version
 * with no content, so the kind is back on its template in code and the
 * history keeps both. Previews and test sends use each template's sample
 * values with links to this site, drawn in the email brand (PRD 145).
 */
import { randomUUID } from "node:crypto";
import {
  type EmailDesign,
  type EmailKind,
  type EmailRendered,
  type EmailTemplateDetail,
  type EmailTemplateDoc,
  type EmailTemplateDraft,
  type EmailTemplateSummary,
  type EmailTree,
  emailKindLabels,
  emailKinds,
  emailTemplateProblem,
  emailTemplateVariables,
  emailVariables,
} from "@repo/contracts";
import { and, type Database, desc, eq, schema, sql } from "@repo/db";
import {
  type EmailEdit,
  renderEmail,
  sampleData,
  templateDefault,
} from "@repo/emails";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { SendEmail } from "../auth/email.js";
import { currentEmailDesign } from "./brand.js";

const { emailTemplates, user } = schema;

type TemplatesEnv = Pick<Environment, "APP_NAME" | "APP_ORIGIN">;

const historyLength = 50;

const columns = {
  version: emailTemplates.version,
  subject: emailTemplates.subject,
  preview: emailTemplates.preview,
  /** False for a Reset. The words themselves are read only when needed. */
  edited: sql<boolean>`(${emailTemplates.content} is not null or ${emailTemplates.design} is not null)`,
  createdAt: emailTemplates.createdAt,
  author: user.name,
};

type Row = {
  version: number;
  subject: string | null;
  preview: string | null;
  edited: boolean;
  createdAt: Date;
  author: string | null;
};

const words = {
  subject: emailTemplates.subject,
  preview: emailTemplates.preview,
  content: emailTemplates.content,
  design: emailTemplates.design,
};

type Words = {
  subject: string | null;
  preview: string | null;
  content: Record<string, unknown> | null;
  design: Record<string, unknown> | null;
};

/**
 * The edit a row holds, or null for a Reset: written words, a design built
 * on the canvas (PRD 146, part C), or both, the design winning.
 */
function asEdit(row: Words | undefined): EmailEdit | null {
  if (!row?.content && !row?.design) return null;
  return {
    subject: row.subject ?? "",
    preview: row.preview ?? "",
    content: (row.content as EmailTemplateDoc | null) ?? null,
    design: (row.design as EmailTree | null) ?? null,
  };
}

/** The written words of an edit, for the words' own routes; null without. */
function asWords(edit: EmailEdit | null): EmailTemplateDraft | null {
  return edit?.content
    ? { subject: edit.subject, preview: edit.preview, content: edit.content }
    : null;
}

function summary(kind: EmailKind, latest: Row | undefined) {
  return {
    kind,
    ...emailKindLabels[kind],
    edited: Boolean(latest?.edited),
    version: latest?.version ?? null,
    updatedAt: latest?.createdAt.toISOString() ?? null,
    updatedBy: latest?.author ?? null,
  } satisfies EmailTemplateSummary;
}

/** One value per kind, made once: a template's words don't change while the server runs. */
function perKind<T>(make: (kind: EmailKind) => Promise<T>) {
  const made = new Map<EmailKind, Promise<T>>();
  return (kind: EmailKind) => {
    let value = made.get(kind);
    if (!value) {
      value = make(kind);
      made.set(kind, value);
      value.catch(() => made.delete(kind));
    }
    return value;
  };
}

export function createEmailTemplates(db: Database, env: TemplatesEnv) {
  const site = { name: env.APP_NAME, origin: env.APP_ORIGIN };

  const history = (kind: EmailKind, limit: number) =>
    db
      .select(columns)
      .from(emailTemplates)
      .leftJoin(user, eq(user.id, emailTemplates.authorId))
      .where(eq(emailTemplates.kind, kind))
      .orderBy(desc(emailTemplates.version))
      .limit(limit);

  /**
   * What a kind sends now: an admin's edit, or null for its template in code.
   * Every send asks, so it reads only the latest version's words.
   */
  async function current(kind: EmailKind) {
    const [latest] = await db
      .select(words)
      .from(emailTemplates)
      .where(eq(emailTemplates.kind, kind))
      .orderBy(desc(emailTemplates.version))
      .limit(1);
    return asEdit(latest);
  }

  /**
   * An email of the kind as it would arrive, with sample values: in the
   * brand's design now, or the one given (the Design page's draft).
   */
  async function preview(
    kind: EmailKind,
    edit: EmailEdit | null,
    design?: EmailDesign,
  ): Promise<EmailRendered> {
    const email = await renderEmail(
      kind,
      sampleData(kind, site.origin),
      { ...site, design: design ?? (await currentEmailDesign()) },
      edit,
    );
    return {
      subject: email.subject,
      html: email.html,
      bytes: Buffer.byteLength(email.html),
    };
  }

  const startOf = perKind((kind) => templateDefault(kind, site.origin));

  async function list() {
    const latest = await db
      .selectDistinctOn([emailTemplates.kind], {
        kind: emailTemplates.kind,
        ...columns,
      })
      .from(emailTemplates)
      .leftJoin(user, eq(user.id, emailTemplates.authorId))
      .orderBy(desc(emailTemplates.kind), desc(emailTemplates.version));
    const byKind = new Map(latest.map((row) => [row.kind, row]));
    return {
      templates: emailKinds.map((kind) => summary(kind, byKind.get(kind))),
    };
  }

  async function detail(kind: EmailKind): Promise<EmailTemplateDetail> {
    const [rows, edit, start] = await Promise.all([
      history(kind, historyLength),
      current(kind),
      startOf(kind),
    ]);
    const sample = await preview(kind, edit);
    const { allowed, required } = emailTemplateVariables[kind];
    return {
      ...summary(kind, rows[0]),
      variables: allowed.map((name) => ({
        name,
        label: emailVariables[name],
        required: required.includes(name),
      })),
      default: start,
      sample,
      current: asWords(edit),
      versions: rows.map((row) => ({
        version: row.version,
        reset: !row.edited,
        subject: row.subject,
        preview: row.preview,
        createdAt: row.createdAt.toISOString(),
        author: row.author,
      })),
    };
  }

  /** One saved version's words, to load into the editor; null for a Reset. */
  async function version(kind: EmailKind, number: number) {
    const [row] = await db
      .select(words)
      .from(emailTemplates)
      .where(
        and(eq(emailTemplates.kind, kind), eq(emailTemplates.version, number)),
      )
      .limit(1);
    if (!row)
      throw new HTTPException(404, {
        message: "There's no such version of this email",
      });
    return { version: number, edit: asWords(asEdit(row)) };
  }

  /** A new version of the kind, numbered after the last; a race retries once. */
  async function addVersion(
    kind: EmailKind,
    edit: EmailEdit | null,
    authorId: string,
  ) {
    for (let attempt = 0; ; attempt++) {
      try {
        await db.insert(emailTemplates).values({
          id: randomUUID(),
          kind,
          version: sql`(select coalesce(max(${emailTemplates.version}), 0) + 1 from ${emailTemplates} where ${emailTemplates.kind} = ${kind})`,
          subject: edit?.subject ?? null,
          preview: edit?.preview ?? null,
          content: edit?.content ?? null,
          design: edit?.design ?? null,
          authorId,
        });
        return;
      } catch (error) {
        if (attempt > 0 || !isUniqueViolation(error)) throw error;
      }
    }
  }

  /** Save an edit as what the kind sends. Refused when it's missing a variable it needs. */
  async function save(
    kind: EmailKind,
    draft: EmailTemplateDraft,
    authorId: string,
  ) {
    const problem = emailTemplateProblem(kind, draft);
    if (problem) throw new HTTPException(400, { message: problem });
    // Written words would replace a design built on the canvas (PRD 146,
    // part C), which then wins at sending: that design is edited there.
    if ((await current(kind))?.design)
      throw new HTTPException(409, {
        message:
          "This email is built in the editor now: change its words there, in Admin → Emails",
      });
    await addVersion(kind, draft, authorId);
    return detail(kind);
  }

  /** Back to the template in code. A kind already on it is left as it is. */
  async function reset(kind: EmailKind, authorId: string) {
    if (await current(kind)) await addVersion(kind, null, authorId);
    return detail(kind);
  }

  /** The draft, or what sends now, to one address with sample values. */
  async function sendTest(
    kind: EmailKind,
    to: string,
    draft: EmailTemplateDraft | null,
    send: SendEmail,
  ) {
    const problem = draft && emailTemplateProblem(kind, draft);
    if (problem) throw new HTTPException(400, { message: problem });
    const edit = draft ?? (await current(kind));
    await send({ kind, email: to, ...sampleData(kind, site.origin) }, { edit });
  }

  /** The latest version's row: what sends, when and by whom. */
  async function latest(kind: EmailKind) {
    const [row] = await db
      .select({
        ...words,
        createdAt: emailTemplates.createdAt,
        author: user.name,
      })
      .from(emailTemplates)
      .leftJoin(user, eq(user.id, emailTemplates.authorId))
      .where(eq(emailTemplates.kind, kind))
      .orderBy(desc(emailTemplates.version))
      .limit(1);
    return row
      ? {
          edit: asEdit(row),
          createdAt: row.createdAt.toISOString(),
          author: row.author ?? null,
        }
      : null;
  }

  return {
    current,
    latest,
    start: startOf,
    addVersion,
    preview,
    list,
    detail,
    version,
    save,
    reset,
    sendTest,
  };
}

export type EmailTemplates = ReturnType<typeof createEmailTemplates>;
