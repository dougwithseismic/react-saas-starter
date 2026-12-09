import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  type AudienceOverview,
  audienceLimits,
  type ContactInput,
  contactInputSchema,
  type Download,
  type DownloadDetail,
  type DownloadRequestInput,
  downloadInputSchema,
  downloadRequestInputSchema,
  type downloadUpdateSchema,
  type Enquiry,
  type EnquiryListQuery,
  type EnquiryStatus,
  type OpenedDownload,
  type SubscribeInput,
  type SubscribeResult,
  type Subscriber,
  type SubscriberListQuery,
  type SubscriptionState,
  subscribeInputSchema,
  type ToolResultEmailInput,
  toCsv,
  toolPage,
  toolResultEmailInputSchema,
  toolResultPath,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import type { Environment } from "../../config/env.js";
import { fullView, type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import { cleanPath, referrerHost } from "../analytics/store.js";
import {
  createEmailSender,
  emailConfigured,
  missingEmailSettings,
  type TransactionalEmail,
} from "../auth/email.js";
import { createAudienceProperties, propertiesShown } from "./properties.js";

const { subscribers, enquiries, downloads, downloadRequests } = schema;

export type SendEmail = ReturnType<typeof createEmailSender>;
type AudienceLogger = Pick<Logger, "warn" | "info">;

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const contains = (term: string) =>
  `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
const iso = (date: Date | null) => (date ? date.toISOString() : null);
/** Addresses an import reads or writes at once. */
const importChunk = 1000;

/**
 * Signups and downloads are bots when the honeypot is filled or the form was
 * sent faster than a person could. They're answered like a success.
 */
export function looksLikeBot(
  input: { nickname?: string; elapsedMs?: number },
  minimumMs: number,
) {
  return (
    Boolean(input.nickname?.trim()) ||
    input.elapsedMs === undefined ||
    input.elapsedMs < minimumMs
  );
}

/** Answered as is: the error handler sends its status and message. */
export class AudienceError extends HTTPException {
  constructor(status: 404 | 409, message: string) {
    super(status, { message });
  }
}

/** A stored enquiry, as listeners hear it. */
export type EnquiryReceived = {
  id: string;
  name: string;
  email: string;
  company: string | null;
  website: string | null;
  topic: string | null;
  message: string;
  page: string | null;
  createdAt: Date;
};

/** Where a new subscriber came from: kept on their row the first time. */
export type AudienceVisit = {
  source: string;
  page?: string;
  referrer?: string;
  utm?: SubscribeInput["utm"];
};

/** Where a confirm link goes after, and the paywall browser it opens. */
type ConfirmThen = { next?: string; open?: string | null };

/** A download's link to email, and who asked for it (PRD 95). */
export type SendDownloadInput = AudienceVisit & { slug: string; email: string };

/*
 * People as a read-only account reads them (PRD 114): a real subscriber's
 * address masked and where they came from kept but for any address in it; a
 * real enquiry's sender by their initials, their company the same, and what
 * they wrote and their site hidden. The demo's own people read in full.
 */
function subscriberShown(row: Subscriber, privacy: Privacy): Subscriber {
  if (privacy.shows(row.id)) return row;
  return {
    ...row,
    email: privacy.email(row.email),
    firstPage: privacy.emailsIn(row.firstPage),
    referrer: privacy.emailsIn(row.referrer),
    utmSource: privacy.emailsIn(row.utmSource),
    utmMedium: privacy.emailsIn(row.utmMedium),
    utmCampaign: privacy.emailsIn(row.utmCampaign),
    utmTerm: privacy.emailsIn(row.utmTerm),
    utmContent: privacy.emailsIn(row.utmContent),
    properties:
      row.properties && propertiesShown(row.properties, privacy, row.id),
  };
}

function enquiryShown(row: Enquiry, privacy: Privacy): Enquiry {
  if (privacy.shows(row.id)) return row;
  return {
    ...row,
    name: privacy.name(row.name),
    email: privacy.email(row.email),
    company: privacy.name(row.company),
    website: privacy.text(row.website),
    message: privacy.text(row.message),
    page: privacy.emailsIn(row.page),
  };
}

export function createAudience(
  db: Database,
  env: Environment,
  {
    logger,
    sendEmail = createEmailSender(env),
    now = () => new Date(),
  }: {
    logger: AudienceLogger;
    sendEmail?: SendEmail;
    now?: () => Date;
  },
) {
  const origin = env.APP_ORIGIN.replace(/\/$/, "");
  const ownHost = new URL(origin).hostname.replace(/^www\./, "");

  // A subscriber's confirm and unsubscribe tokens are derived from their id,
  // so every email ever sent to them keeps working. Only hashes are stored.
  const tokenFor = (purpose: "confirm" | "unsubscribe", id: string) =>
    createHmac("sha256", env.BETTER_AUTH_SECRET)
      .update(`audience:${purpose}:${id}`)
      .digest("base64url");
  const links = (id: string) => ({
    confirm: `${origin}/email/confirm?token=${tokenFor("confirm", id)}`,
    unsubscribe: `${origin}/email/unsubscribe?token=${tokenFor("unsubscribe", id)}`,
  });
  /**
   * The confirm link, going on to `next` after, and with `open` (a paywall's
   * "Free with your email", PRD 94 part B) the browser to open for good.
   */
  const confirmLink = (id: string, then: ConfirmThen = {}) => {
    const next = then.next ? `&next=${encodeURIComponent(then.next)}` : "";
    const open = then.open ? `&open=${encodeURIComponent(then.open)}` : "";
    return `${links(id).confirm}${next}${open}`;
  };

  /** Sends one email; never throws. Without email set up, logs in development. */
  async function deliver(message: TransactionalEmail) {
    if (!emailConfigured(env)) {
      if (env.NODE_ENV === "development")
        logger.info(
          { kind: message.kind, url: message.url },
          "Audience email not sent: email isn't set up",
        );
      return false;
    }
    try {
      await sendEmail(message);
      return true;
    } catch (error) {
      logger.warn(
        {
          kind: message.kind,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Audience email failed",
      );
      return false;
    }
  }

  /**
   * Emails a download's link to a subscriber and records the request. True
   * when the email went.
   */
  async function emailDownload(
    download: typeof downloads.$inferSelect,
    row: typeof subscribers.$inferSelect,
    context: { source: string; page?: string },
  ) {
    const token = randomBytes(32).toString("base64url");
    const requestId = crypto.randomUUID();
    await db.insert(downloadRequests).values({
      id: requestId,
      downloadId: download.id,
      subscriberId: row.id,
      tokenHash: sha256(token),
      source: context.source,
      page: cleanPath(context.page),
      createdAt: now(),
    });
    const sent = await deliver({
      kind: "download",
      email: row.email,
      name: "",
      url: `${origin}/email/download?token=${token}`,
      title: download.title,
      unsubscribeUrl: links(row.id).unsubscribe,
    });
    if (sent)
      await db
        .update(downloadRequests)
        .set({ sentAt: now() })
        .where(eq(downloadRequests.id, requestId));
    return sent;
  }

  async function byToken(purpose: "confirm" | "unsubscribe", token: string) {
    const column =
      purpose === "confirm"
        ? subscribers.confirmTokenHash
        : subscribers.unsubscribeTokenHash;
    const [row] = await db
      .select()
      .from(subscribers)
      .where(eq(column, sha256(token)))
      .limit(1);
    return row ?? null;
  }

  /**
   * The subscriber for an address, created when new with where they came
   * from. An existing row keeps its first source.
   */
  async function findOrCreate(email: string, context: AudienceVisit) {
    const [existing] = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.email, email))
      .limit(1);
    if (existing) return existing;
    const id = crypto.randomUUID();
    const [created] = await db
      .insert(subscribers)
      .values({
        id,
        email,
        status: "pending",
        source: context.source,
        firstPage: cleanPath(context.page),
        referrer: referrerHost(context.referrer, ownHost),
        utmSource: context.utm?.source || null,
        utmMedium: context.utm?.medium || null,
        utmCampaign: context.utm?.campaign || null,
        utmTerm: context.utm?.term || null,
        utmContent: context.utm?.content || null,
        confirmTokenHash: sha256(tokenFor("confirm", id)),
        unsubscribeTokenHash: sha256(tokenFor("unsubscribe", id)),
        createdAt: now(),
        updatedAt: now(),
      })
      .onConflictDoNothing({ target: subscribers.email })
      .returning();
    if (created) return created;
    // Another request created it a moment ago.
    const [raced] = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.email, email))
      .limit(1);
    if (!raced) throw new Error("Subscriber vanished");
    return raced;
  }

  async function confirmRow(row: typeof subscribers.$inferSelect) {
    if (row.status === "pending" && row.consentAt) {
      const at = now();
      await db
        .update(subscribers)
        .set({ status: "confirmed", confirmedAt: at, updatedAt: at })
        .where(eq(subscribers.id, row.id));
      for (const listener of confirmListeners)
        await Promise.resolve(
          listener({ id: row.id, email: row.email, at }),
        ).catch(() => undefined);
      return true;
    }
    return false;
  }

  const subscriberFilters = (
    query: Pick<SubscriberListQuery, "q" | "status" | "source">,
  ) => {
    // Rows without consent asked only for a download.
    const filters: SQL[] = [isNotNull(subscribers.consentAt)];
    if (query.q) filters.push(ilike(subscribers.email, contains(query.q)));
    if (query.status) filters.push(eq(subscribers.status, query.status));
    if (query.source) filters.push(eq(subscribers.source, query.source));
    return and(...filters);
  };
  const enquiryFilters = (query: Pick<EnquiryListQuery, "q" | "status">) => {
    const filters: SQL[] = [];
    if (query.q) {
      const term = contains(query.q);
      const match = or(
        ilike(enquiries.name, term),
        ilike(enquiries.email, term),
        ilike(enquiries.company, term),
        ilike(enquiries.message, term),
      );
      if (match) filters.push(match);
    }
    if (query.status) filters.push(eq(enquiries.status, query.status));
    return filters.length ? and(...filters) : undefined;
  };
  const downloadCount = sql<number>`(select count(*)::int from ${downloadRequests} where ${downloadRequests.subscriberId} = "subscribers"."id")`;
  const subscriberDto = (
    row: typeof subscribers.$inferSelect & { downloads: number },
  ): Subscriber => ({
    id: row.id,
    email: row.email,
    status: row.status as Subscriber["status"],
    source: row.source,
    consentText: row.consentText,
    consentAt: iso(row.consentAt),
    firstPage: row.firstPage,
    referrer: row.referrer,
    utmSource: row.utmSource,
    utmMedium: row.utmMedium,
    utmCampaign: row.utmCampaign,
    utmTerm: row.utmTerm,
    utmContent: row.utmContent,
    createdAt: row.createdAt.toISOString(),
    confirmedAt: iso(row.confirmedAt),
    unsubscribedAt: iso(row.unsubscribedAt),
    downloads: row.downloads,
  });
  const enquiryDto = (row: typeof enquiries.$inferSelect): Enquiry => ({
    id: row.id,
    name: row.name,
    email: row.email,
    company: row.company,
    website: row.website,
    topic: row.topic,
    message: row.message,
    page: row.page,
    status: row.status as EnquiryStatus,
    createdAt: row.createdAt.toISOString(),
    handledAt: iso(row.handledAt),
  });
  // Qualified by hand: in a one-table select drizzle writes columns bare, and
  // a bare "id" inside the subquery would mean the request's id.
  const downloadId = sql`"downloads"."id"`;
  const downloadStats = {
    requests: sql<number>`(select count(*)::int from ${downloadRequests} where ${downloadRequests.downloadId} = ${downloadId})`,
    opened: sql<number>`(select count(*)::int from ${downloadRequests} where ${downloadRequests.downloadId} = ${downloadId} and ${downloadRequests.firstOpenedAt} is not null)`,
  };
  const downloadDto = (
    row: typeof downloads.$inferSelect & { requests: number; opened: number },
  ): Download => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    url: row.url,
    createdAt: row.createdAt.toISOString(),
    requests: row.requests,
    opened: row.opened,
  });

  // Told about each stored enquiry (outbound webhooks, PRD 67); must not
  // throw.
  const enquiryListeners: Array<(enquiry: EnquiryReceived) => unknown> = [];
  // Told about each unsubscribe, from any link (the newsletter's results,
  // PRD 100); must not throw.
  const unsubscribeListeners: Array<
    (left: { id: string; email: string; at: Date }) => unknown
  > = [];
  // Told about each signup waiting on its confirmation (newsletter
  // referrals, PRD 100 part B). `fresh`: the address never consented
  // before. Must not throw.
  type Signup = {
    id: string;
    email: string;
    fresh: boolean;
    referral: string | null;
  };
  const subscribeListeners: Array<(signup: Signup) => unknown> = [];
  /** Tells the signup listeners, whose failures never stop a signup. */
  async function toldSubscribed(signup: Signup) {
    for (const listener of subscribeListeners)
      await Promise.resolve(listener(signup)).catch(() => undefined);
  }
  // Told when an address confirms (welcome emails and referrals, PRD 100
  // part B); must not throw.
  const confirmListeners: Array<
    (confirmed: { id: string; email: string; at: Date }) => unknown
  > = [];
  // Whether a paywall link went unsent for want of its template: said once.
  let warnedOpenLink = false;
  // Asked, when a confirm link carries `open`, whether it opened the
  // paywall's browser (PRD 94, part B).
  const openListeners: Array<
    (
      open: string,
      subscriber: { id: string; email: string },
    ) => Promise<boolean> | boolean
  > = [];
  const properties = createAudienceProperties(db, logger);

  return {
    /** What visitors told the site about themselves (PRD 95, part B). */
    properties,

    onEnquiry(listener: (enquiry: EnquiryReceived) => unknown) {
      enquiryListeners.push(listener);
    },
    onUnsubscribed(
      listener: (left: { id: string; email: string; at: Date }) => unknown,
    ) {
      unsubscribeListeners.push(listener);
    },
    onSubscribed(listener: (typeof subscribeListeners)[number]) {
      subscribeListeners.push(listener);
    },
    onConfirmed(listener: (typeof confirmListeners)[number]) {
      confirmListeners.push(listener);
    },
    onOpen(
      listener: (
        open: string,
        subscriber: { id: string; email: string },
      ) => Promise<boolean> | boolean,
    ) {
      openListeners.push(listener);
    },
    /** A subscriber's unsubscribe token, for links in a newsletter email. */
    unsubscribeToken: (id: string) => tokenFor("unsubscribe", id),
    /** The subscriber an unsubscribe link belongs to, or null. */
    byUnsubscribeToken: (token: string) => byToken("unsubscribe", token),
    /** Which of these addresses (lowercased) have a row here already. */
    async existingAddresses(emails: readonly string[]) {
      const found = new Set<string>();
      for (let i = 0; i < emails.length; i += importChunk) {
        const part = emails.slice(i, i + importChunk);
        const rows = await db
          .select({ email: subscribers.email })
          .from(subscribers)
          .where(inArray(subscribers.email, part));
        for (const row of rows) found.add(row.email);
      }
      return found;
    },
    /**
     * Brings over a newsletter's list from another platform (PRD 100, part
     * C1), as the admin attests they subscribed to it there. An address
     * with a row here keeps it as it is. A new one still subscribed there
     * is confirmed, with `consentText` and the day they subscribed there;
     * one who'd left is kept as unsubscribed, so no send reaches them and
     * signing up again asks them to confirm. Nobody is emailed and no
     * listener hears of it: an import starts no welcome emails and counts
     * no referrals. Returns the addresses it added.
     */
    async importSubscribers(
      people: readonly {
        email: string;
        subscribed: boolean;
        since: Date | null;
      }[],
      { source, consentText }: { source: string; consentText: string },
    ) {
      const added = new Set<string>();
      const at = now();
      for (let i = 0; i < people.length; i += importChunk) {
        const rows = people.slice(i, i + importChunk).map((person) => {
          const id = crypto.randomUUID();
          const since = person.since ?? at;
          return {
            id,
            email: person.email,
            status: person.subscribed ? "confirmed" : "unsubscribed",
            consentText,
            consentAt: since,
            source,
            confirmTokenHash: sha256(tokenFor("confirm", id)),
            unsubscribeTokenHash: sha256(tokenFor("unsubscribe", id)),
            createdAt: at,
            updatedAt: at,
            confirmedAt: person.subscribed ? since : null,
            unsubscribedAt: person.subscribed ? null : at,
          };
        });
        const inserted = await db
          .insert(subscribers)
          .values(rows)
          .onConflictDoNothing({ target: subscribers.email })
          .returning({ email: subscribers.email });
        for (const row of inserted) added.add(row.email);
      }
      return added;
    },
    /**
     * Stores a pending subscriber and emails the confirmation link. A
     * confirmed address changes nothing. A pending one isn't emailed again
     * within a couple of minutes. `then` adds where the link goes after,
     * and the browser it opens (a paywall's, PRD 94 part B): asked with
     * `resend` when the address was already waiting on a confirmation.
     * `joined` is a new signup (not a pending address given again), and
     * `emailed` that a confirmation went.
     */
    async subscribe(
      raw: SubscribeInput,
      then: {
        next?: string;
        open?: (
          subscriberId: string,
          context: { resend: boolean },
        ) => Promise<string | null> | string | null;
      } = {},
    ): Promise<SubscribeResult & { joined: boolean; emailed: boolean }> {
      const input = subscribeInputSchema.parse(raw);
      if (looksLikeBot(input, audienceLimits.signupFillMs))
        return { result: "sent", joined: false, emailed: false };
      const row = await findOrCreate(input.email, input);
      if (row.status === "confirmed")
        return { result: "already", joined: false, emailed: false };
      const at = now();
      const fresh = !row.consentAt;
      // A pending signup isn't emailed again within the resend window. The
      // send is claimed in the UPDATE, so two quick signups send one email.
      const waiting = row.status === "pending" && row.consentAt !== null;
      const cutoff = new Date(
        at.getTime() - audienceLimits.resendMinutes * 60_000,
      );
      const [claimed] = await db
        .update(subscribers)
        .set({ confirmationSentAt: at })
        .where(
          and(
            eq(subscribers.id, row.id),
            waiting
              ? or(
                  isNull(subscribers.confirmationSentAt),
                  lt(subscribers.confirmationSentAt, cutoff),
                )
              : undefined,
          ),
        )
        .returning({ id: subscribers.id });
      await db
        .update(subscribers)
        .set({
          status: "pending",
          consentText: input.consent,
          consentAt: at,
          unsubscribedAt: null,
          updatedAt: at,
        })
        .where(eq(subscribers.id, row.id));
      await toldSubscribed({
        id: row.id,
        email: row.email,
        fresh,
        referral: input.referral || null,
      });
      const emailed =
        !!claimed &&
        (await deliver({
          kind: "confirmSubscription",
          email: row.email,
          name: "",
          url: confirmLink(row.id, {
            next: then.next,
            open: await then.open?.(row.id, { resend: waiting }),
          }),
          unsubscribeUrl: links(row.id).unsubscribe,
        }));
      return { result: "sent", joined: !waiting, emailed };
    },

    /**
     * Emails a confirmed subscriber the link that opens a paywall's browser
     * for good (PRD 94, part B): their confirm link, which changes nothing
     * else for them, in its own template. True when it went; without the
     * template, nothing goes and it's logged once.
     */
    async openLink(input: {
      subscriberId: string;
      open: string;
      next: string;
      title: string;
    }) {
      const [row] = await db
        .select()
        .from(subscribers)
        .where(eq(subscribers.id, input.subscriberId))
        .limit(1);
      if (row?.status !== "confirmed") return false;
      if (!emailConfigured(env)) {
        if (!warnedOpenLink)
          logger.warn(
            { missing: missingEmailSettings(env) },
            "Paywall links aren't sent: set up email so a confirmed address can open another browser",
          );
        warnedOpenLink = true;
        return false;
      }
      return deliver({
        kind: "paywallLink",
        email: row.email,
        name: "",
        url: confirmLink(row.id, { next: input.next, open: input.open }),
        title: input.title,
        unsubscribeUrl: links(row.id).unsubscribe,
      });
    },

    /**
     * Confirms the subscriber the link was sent to. Idempotent. With
     * `open`, the paywall's browser it names opens for good once the
     * address is confirmed (`opened`).
     */
    async confirm(
      token: string,
      { open }: { open?: string } = {},
    ): Promise<SubscriptionState | null> {
      const row = await byToken("confirm", token);
      if (!row) return null;
      // An unsubscribed address stays unsubscribed: an old confirmation
      // email can't sign someone back up.
      const confirmedNow = await confirmRow(row);
      const status = (
        confirmedNow ? "confirmed" : row.status
      ) as SubscriptionState["status"];
      let opened: boolean | undefined;
      if (open) {
        opened = false;
        if (status === "confirmed")
          for (const listener of openListeners)
            opened =
              (await listener(open, { id: row.id, email: row.email })) ||
              opened;
      }
      return {
        email: row.email,
        status,
        ...(confirmedNow ? { confirmedNow: true } : {}),
        ...(opened === undefined ? {} : { opened }),
      };
    },

    /** One click from any email; no sign-in. Idempotent. */
    async unsubscribe(token: string): Promise<SubscriptionState | null> {
      const row = await byToken("unsubscribe", token);
      if (!row) return null;
      if (row.status !== "unsubscribed") {
        const at = now();
        await db
          .update(subscribers)
          .set({ status: "unsubscribed", unsubscribedAt: at, updatedAt: at })
          .where(eq(subscribers.id, row.id));
        for (const listener of unsubscribeListeners)
          await Promise.resolve(
            listener({ id: row.id, email: row.email, at }),
          ).catch(() => undefined);
      }
      return { email: row.email, status: "unsubscribed" };
    },

    /**
     * Undoes an unsubscribe from the same link. The link proves the address,
     * so it's confirmed straight away, as long as they once consented.
     */
    async resubscribe(token: string): Promise<SubscriptionState | null> {
      const row = await byToken("unsubscribe", token);
      if (!row) return null;
      if (row.status === "unsubscribed" && row.consentAt) {
        const at = now();
        await db
          .update(subscribers)
          .set({
            status: "confirmed",
            confirmedAt: at,
            unsubscribedAt: null,
            updatedAt: at,
          })
          .where(eq(subscribers.id, row.id));
        return { email: row.email, status: "confirmed" };
      }
      return {
        email: row.email,
        status: row.status as SubscriptionState["status"],
      };
    },

    /** Stores an enquiry and emails the owner (CONTACT_EMAIL, or every admin). */
    async contact(raw: ContactInput) {
      const input = contactInputSchema.parse(raw);
      if (looksLikeBot(input, audienceLimits.contactFillMs)) return;
      const id = crypto.randomUUID();
      const enquiry: EnquiryReceived = {
        id,
        name: input.name,
        email: input.email,
        company: input.company || null,
        website: input.website || null,
        topic: input.topic || null,
        message: input.message,
        page: cleanPath(input.page),
        createdAt: now(),
      };
      await db.insert(enquiries).values(enquiry);
      for (const listener of enquiryListeners) void listener(enquiry);
      const owners = env.CONTACT_EMAIL
        ? [{ email: env.CONTACT_EMAIL, name: "" }]
        : await db
            .select({ email: schema.user.email, name: schema.user.name })
            .from(schema.user)
            .where(eq(schema.user.role, "admin"));
      const from = input.company
        ? `${input.name} (${input.company})`
        : input.name;
      await Promise.all(
        owners.map((owner) =>
          deliver({
            kind: "enquiry",
            email: owner.email,
            name: input.name,
            url: `${origin}/admin/audience?tab=enquiries&selected=${id}`,
            subject: input.topic
              ? `New enquiry from ${from}: ${input.topic}`
              : `New enquiry from ${from}`,
            body: input.message,
            replyTo: input.email,
          }),
        ),
      );
    },

    /**
     * Emails a link to a download. Asking with the consent box ticked also
     * signs the address up: opening the link confirms it.
     */
    async requestDownload(raw: DownloadRequestInput) {
      const input = downloadRequestInputSchema.parse(raw);
      const [download] = await db
        .select()
        .from(downloads)
        .where(eq(downloads.slug, input.slug))
        .limit(1);
      if (!download)
        throw new AudienceError(
          404,
          "This download isn't available right now. Please try again later.",
        );
      if (looksLikeBot(input, audienceLimits.signupFillMs)) return;
      const source = input.source ?? `download:${download.slug}`;
      const row = await findOrCreate(input.email, { ...input, source });
      if (input.consent && row.status !== "confirmed") {
        const at = now();
        await db
          .update(subscribers)
          .set({
            status: "pending",
            consentText: input.consent,
            consentAt: at,
            updatedAt: at,
          })
          .where(eq(subscribers.id, row.id));
      }
      await emailDownload(download, row, { source, page: input.page });
    },

    /**
     * Emails a download's link to whoever filled in a form (PRD 95): a
     * form's "Email a download" step, once the form's own bot checks have
     * passed. `missing` when no download has that slug; `unsent` when the
     * email didn't go (not set up, or the provider failed), so the step
     * can try again.
     */
    async sendDownload(
      input: SendDownloadInput,
    ): Promise<"sent" | "missing" | "unsent"> {
      const [download] = await db
        .select()
        .from(downloads)
        .where(eq(downloads.slug, input.slug))
        .limit(1);
      if (!download) return "missing";
      const row = await findOrCreate(input.email.trim().toLowerCase(), input);
      return (await emailDownload(download, row, input)) ? "sent" : "unsent";
    },

    /**
     * Emails a free tool's result (PRD 42): the link to the tool with the
     * visitor's inputs. Ticking the consent box also signs the address up,
     * told to the signup listeners as a signup is (a referral counts); then
     * the link confirms the subscription first and goes on to the result.
     */
    async emailToolResult(raw: ToolResultEmailInput) {
      const input = toolResultEmailInputSchema.parse(raw);
      if (looksLikeBot(input, audienceLimits.signupFillMs)) return;
      const source = `tool:${input.slug}`;
      const row = await findOrCreate(input.email, { ...input, source });
      const at = now();
      const subscribing = Boolean(input.consent) && row.status !== "confirmed";
      if (subscribing) {
        await db
          .update(subscribers)
          .set({
            status: "pending",
            consentText: input.consent,
            consentAt: at,
            unsubscribedAt: null,
            updatedAt: at,
          })
          .where(eq(subscribers.id, row.id));
        await toldSubscribed({
          id: row.id,
          email: row.email,
          fresh: !row.consentAt,
          referral: input.referral || null,
        });
      }
      const path = toolResultPath(input.slug, input.query);
      const link = links(row.id);
      await deliver({
        kind: "toolResult",
        email: row.email,
        name: "",
        url: subscribing
          ? `${link.confirm}&next=${encodeURIComponent(path)}`
          : `${origin}${path}`,
        title: toolPage(input.slug).title,
        unsubscribeUrl: link.unsubscribe,
      });
    },

    /** Opens a download from its emailed link and records the first open. */
    async openDownload(token: string): Promise<OpenedDownload | null> {
      const [found] = await db
        .select({
          request: downloadRequests,
          download: downloads,
          subscriber: subscribers,
        })
        .from(downloadRequests)
        .innerJoin(downloads, eq(downloads.id, downloadRequests.downloadId))
        .innerJoin(
          subscribers,
          eq(subscribers.id, downloadRequests.subscriberId),
        )
        .where(eq(downloadRequests.tokenHash, sha256(token)))
        .limit(1);
      if (!found) return null;
      if (!found.request.firstOpenedAt)
        await db
          .update(downloadRequests)
          .set({ firstOpenedAt: now() })
          .where(eq(downloadRequests.id, found.request.id));
      const confirmed = await confirmRow(found.subscriber);
      return {
        title: found.download.title,
        description: found.download.description,
        url: found.download.url,
        confirmed,
      };
    },

    // Admin → Audience.

    async overview(): Promise<AudienceOverview> {
      const days = audienceLimits.sparklineDays;
      const [[statuses], [enquiryTotals], [downloadTotals], daily, sources] =
        await Promise.all([
          db
            .select({
              confirmed: sql<number>`count(*) filter (where ${subscribers.status} = 'confirmed')::int`,
              pending: sql<number>`count(*) filter (where ${subscribers.status} = 'pending')::int`,
              unsubscribed: sql<number>`count(*) filter (where ${subscribers.status} = 'unsubscribed')::int`,
            })
            .from(subscribers)
            .where(isNotNull(subscribers.consentAt)),
          db
            .select({
              all: sql<number>`count(*)::int`,
              fresh: sql<number>`count(*) filter (where ${enquiries.status} = 'new')::int`,
            })
            .from(enquiries),
          db
            .select({
              all: sql<number>`count(*)::int`,
              opened: sql<number>`count(${downloadRequests.firstOpenedAt})::int`,
            })
            .from(downloadRequests),
          db.execute<{
            day: string;
            confirmed: number;
            enquiries: number;
            downloads: number;
          }>(sql`
            with days as (
              select generate_series(
                (now() at time zone 'utc')::date - ${days - 1}::int,
                (now() at time zone 'utc')::date,
                interval '1 day'
              )::date as day
            )
            select
              to_char(days.day, 'YYYY-MM-DD') as day,
              (select count(*)::int from ${subscribers}
                where (${subscribers.confirmedAt} at time zone 'utc')::date = days.day) as confirmed,
              (select count(*)::int from ${enquiries}
                where (${enquiries.createdAt} at time zone 'utc')::date = days.day) as enquiries,
              (select count(*)::int from ${downloadRequests}
                where (${downloadRequests.createdAt} at time zone 'utc')::date = days.day) as downloads
            from days
            order by days.day
          `),
          db
            .selectDistinct({ source: subscribers.source })
            .from(subscribers)
            .where(isNotNull(subscribers.consentAt))
            .orderBy(subscribers.source),
        ]);
      return {
        totals: {
          confirmed: statuses?.confirmed ?? 0,
          pending: statuses?.pending ?? 0,
          unsubscribed: statuses?.unsubscribed ?? 0,
          enquiries: enquiryTotals?.all ?? 0,
          newEnquiries: enquiryTotals?.fresh ?? 0,
          downloadRequests: downloadTotals?.all ?? 0,
          downloadsOpened: downloadTotals?.opened ?? 0,
        },
        daily: daily.rows.map((row) => ({
          day: row.day,
          confirmed: Number(row.confirmed),
          enquiries: Number(row.enquiries),
          downloads: Number(row.downloads),
        })),
        sources: sources.map((row) => row.source),
        email: {
          confirmation: emailConfigured(env),
          download: emailConfigured(env),
          enquiry: emailConfigured(env),
          paywallLink: emailConfigured(env),
          settings: missingEmailSettings(env),
        },
      };
    },

    async subscribers(query: SubscriberListQuery, privacy: Privacy = fullView) {
      // A read-only account's search matches only the demo's own people.
      const where = and(
        subscriberFilters(query),
        privacy.limitsSearch(query.q) ? sampleRow(subscribers.id) : undefined,
      );
      const [rows, [total]] = await Promise.all([
        db
          .select({ row: subscribers, downloads: downloadCount })
          .from(subscribers)
          .where(where)
          .orderBy(desc(subscribers.createdAt), desc(subscribers.id))
          .limit(query.pageSize)
          .offset((query.page - 1) * query.pageSize),
        db.select({ n: count() }).from(subscribers).where(where),
      ]);
      const told = await properties.forEmails(rows.map(({ row }) => row.email));
      return {
        subscribers: rows.map(({ row, downloads }) =>
          subscriberShown(
            {
              ...subscriberDto({ ...row, downloads }),
              properties: told.get(row.email.toLowerCase()) ?? {},
            },
            privacy,
          ),
        ),
        total: total?.n ?? 0,
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    /** The filtered list as CSV, newest first. */
    async subscribersCsv(
      query: Omit<SubscriberListQuery, "page" | "pageSize">,
    ) {
      const rows = await db
        .select()
        .from(subscribers)
        .where(subscriberFilters(query))
        .orderBy(desc(subscribers.createdAt));
      // What they told the site (PRD 95, part B): a column per property.
      const told = await properties.forEmails(rows.map((row) => row.email));
      const keys = [
        ...new Set([...told.values()].flatMap((found) => Object.keys(found))),
      ].sort();
      return toCsv([
        [
          "email",
          "status",
          "source",
          "signed_up",
          "confirmed",
          "unsubscribed",
          "first_page",
          "referrer",
          "utm_source",
          "utm_medium",
          "utm_campaign",
          "utm_term",
          "utm_content",
          "consent",
          ...keys,
        ],
        ...rows.map((row) => [
          row.email,
          row.status,
          row.source,
          iso(row.createdAt),
          iso(row.confirmedAt),
          iso(row.unsubscribedAt),
          row.firstPage,
          row.referrer,
          row.utmSource,
          row.utmMedium,
          row.utmCampaign,
          row.utmTerm,
          row.utmContent,
          row.consentText,
          ...keys.map(
            (key) => told.get(row.email.toLowerCase())?.[key]?.label ?? null,
          ),
        ]),
      ]);
    },

    /** Erases a subscriber and their download requests. */
    async deleteSubscriber(id: string) {
      const [row] = await db
        .delete(subscribers)
        .where(eq(subscribers.id, id))
        .returning({ email: subscribers.email });
      if (!row) throw new AudienceError(404, "Subscriber not found");
      await properties.eraseEmail(row.email);
    },

    async enquiries(query: EnquiryListQuery, privacy: Privacy = fullView) {
      const where = and(
        enquiryFilters(query),
        privacy.limitsSearch(query.q) ? sampleRow(enquiries.id) : undefined,
      );
      const [rows, [total]] = await Promise.all([
        db
          .select()
          .from(enquiries)
          .where(where)
          .orderBy(desc(enquiries.createdAt), desc(enquiries.id))
          .limit(query.pageSize)
          .offset((query.page - 1) * query.pageSize),
        db.select({ n: count() }).from(enquiries).where(where),
      ]);
      return {
        enquiries: rows.map((row) => enquiryShown(enquiryDto(row), privacy)),
        total: total?.n ?? 0,
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    async enquiriesCsv(query: Omit<EnquiryListQuery, "page" | "pageSize">) {
      const rows = await db
        .select()
        .from(enquiries)
        .where(enquiryFilters(query))
        .orderBy(desc(enquiries.createdAt));
      return toCsv([
        [
          "received",
          "status",
          "name",
          "email",
          "company",
          "website",
          "topic",
          "page",
          "message",
        ],
        ...rows.map((row) => [
          iso(row.createdAt),
          row.status,
          row.name,
          row.email,
          row.company,
          row.website,
          row.topic,
          row.page,
          row.message,
        ]),
      ]);
    },

    /** One enquiry, for a link to it that isn't on the list's page. */
    async enquiry(id: string, privacy: Privacy = fullView) {
      const [row] = await db
        .select()
        .from(enquiries)
        .where(eq(enquiries.id, id))
        .limit(1);
      if (!row) throw new AudienceError(404, "Enquiry not found");
      return enquiryShown(enquiryDto(row), privacy);
    },

    async setEnquiryStatus(id: string, status: EnquiryStatus, adminId: string) {
      const at = now();
      const [row] = await db
        .update(enquiries)
        .set(
          status === "handled"
            ? { status, handledAt: at, handledBy: adminId }
            : { status, handledAt: null, handledBy: null },
        )
        .where(eq(enquiries.id, id))
        .returning();
      if (!row) throw new AudienceError(404, "Enquiry not found");
      return enquiryDto(row);
    },

    async downloads() {
      const rows = await db
        .select({ row: downloads, ...downloadStats })
        .from(downloads)
        .orderBy(desc(downloads.createdAt));
      return {
        downloads: rows.map(({ row, requests, opened }) =>
          downloadDto({ ...row, requests, opened }),
        ),
      };
    },

    /** One download with its 20 most recent requests. */
    async download(
      id: string,
      privacy: Privacy = fullView,
    ): Promise<DownloadDetail> {
      const [found] = await db
        .select({ row: downloads, ...downloadStats })
        .from(downloads)
        .where(eq(downloads.id, id))
        .limit(1);
      if (!found) throw new AudienceError(404, "Download not found");
      const recent = await db
        .select({
          id: downloadRequests.id,
          subscriberId: subscribers.id,
          email: subscribers.email,
          createdAt: downloadRequests.createdAt,
          sentAt: downloadRequests.sentAt,
          firstOpenedAt: downloadRequests.firstOpenedAt,
        })
        .from(downloadRequests)
        .innerJoin(
          subscribers,
          eq(subscribers.id, downloadRequests.subscriberId),
        )
        .where(eq(downloadRequests.downloadId, id))
        .orderBy(desc(downloadRequests.createdAt))
        .limit(20);
      return {
        ...downloadDto({
          ...found.row,
          requests: found.requests,
          opened: found.opened,
        }),
        recent: recent.map((item) => ({
          id: item.id,
          email: privacy.email(item.email, item.id, item.subscriberId),
          createdAt: item.createdAt.toISOString(),
          sentAt: iso(item.sentAt),
          firstOpenedAt: iso(item.firstOpenedAt),
        })),
      };
    },

    async createDownload(raw: z.input<typeof downloadInputSchema>) {
      const input = downloadInputSchema.parse(raw);
      const id = crypto.randomUUID();
      const [row] = await db
        .insert(downloads)
        .values({ id, ...input, createdAt: now(), updatedAt: now() })
        .onConflictDoNothing({ target: downloads.slug })
        .returning();
      if (!row)
        throw new AudienceError(409, "Another download already uses that slug");
      return downloadDto({ ...row, requests: 0, opened: 0 });
    },

    async updateDownload(
      id: string,
      input: z.infer<typeof downloadUpdateSchema>,
    ) {
      try {
        const [row] = await db
          .update(downloads)
          .set({ ...input, updatedAt: now() })
          .where(eq(downloads.id, id))
          .returning();
        if (!row) throw new AudienceError(404, "Download not found");
      } catch (error) {
        if (isUniqueViolation(error))
          throw new AudienceError(
            409,
            "Another download already uses that slug",
          );
        throw error;
      }
      return this.download(id);
    },

    async deleteDownload(id: string) {
      const [row] = await db
        .delete(downloads)
        .where(eq(downloads.id, id))
        .returning({ id: downloads.id });
      if (!row) throw new AudienceError(404, "Download not found");
    },
  };
}
export type Audience = ReturnType<typeof createAudience>;
