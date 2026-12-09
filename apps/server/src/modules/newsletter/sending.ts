/*
 * Sending the newsletter (PRD 100, part A): the broadcast queue, the test
 * send and pre-send check, the provider's events, branded click tracking,
 * honest opens, suppressions and the sending settings. Every email is a
 * row in newsletter_deliveries, unique per send and address, claimed in
 * batches with SKIP LOCKED, so a retried tick or a second replica can't
 * email anyone twice. Nothing here sends while the sending domain's SPF,
 * DKIM and DMARC fail (the block is checked when a send is created and
 * when it's resumed).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  absoluteUrl,
  complaintRate,
  complaintRates,
  type DnsCheck,
  type EmailCopy,
  type EmailDesign,
  type EmailFrame,
  fillEmail,
  fromAddress,
  type NewsletterSettings,
  type NewsletterSettingsInput,
  newsletterLimits,
  newsletterSettingsSchema,
  type PostResults,
  type PresendCheck,
  presendIssues,
  type RenderedEmail,
  readPoll,
  type SendingOverview,
  type SubjectTestResults,
  type Suppression,
  type SuppressionReason,
  subjectOf,
  subjectVariants,
  suppressionReasons,
  warmupCap,
  withoutPixel,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  schema,
  sql,
} from "@repo/db";
import { renderNewsletterEmail } from "@repo/emails";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { byMachine } from "../../lib/tracking-pixel.js";
import type { Audience } from "../audience/service.js";
import type { Audit } from "../audit/service.js";
import { currentEmailDesign } from "../email/brand.js";
import { emailCardsFor } from "../email/cards.js";
import type { OutgoingEmail, Transport } from "../email/transport.js";
import { TransportError } from "../email/transport.js";
import { createPolls, type Polls } from "../polls/service.js";
import { checkDomain, type DnsResolver, systemResolver } from "./dns.js";
import { recipientsOf } from "./recipients.js";
import { campaignRevenue } from "./revenue.js";
import {
  blockReason,
  broadcastsOf,
  deliveryCounts,
  type NewsletterPosts,
  newsletterActor,
  type PostRow,
  readSettings,
  type SendContent,
  type SendRow,
  settingsId,
  summariesOf,
} from "./service.js";
import {
  pickWinner,
  type SubjectTestState,
  splitForTest,
  testStateOf,
  tooSmallToSplit,
} from "./subject-test.js";
import type { ProviderEvent } from "./webhooks.js";

const {
  newsletterSends: sends,
  newsletterDeliveries: deliveries,
  newsletterLinks: links,
  newsletterClicks: clicks,
  newsletterSuppressions: suppressions,
  newsletterSettings: settingsTable,
  subscribers,
} = schema;
type DeliveryRow = typeof deliveries.$inferSelect;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Db = Database | Tx;

const dayMs = 24 * 60 * 60 * 1000;
/** A claim older than this was interrupted: the server stopped mid-call. */
const staleMs = 10 * 60 * 1000;
const maxAttempts = 5;
/** Batches one tick sends, so a tick ends while others wait their turn. */
const batchesPerTick = 10;
/** Sent welcome emails before their complaints can pause sending. */
const welcomeComplaintMinimum = 200;
/** The subject a subject line test's arm sends: B's, or the post's own. */
const armSubject = (
  content: SendContent,
  variant: string | null | undefined,
) => (variant === "b" && content.subjectB ? content.subjectB : content.subject);
/** Apple's Mail Privacy Protection fetches from its own 17.0.0.0/8. */
const appleProxy = (ip: string | undefined) => !!ip && /^17\./.test(ip);

export type ProviderInfo = {
  kind: SendingOverview["provider"]["kind"];
  transport: Transport | null;
  problem: string | null;
  webhook: boolean;
};

export type SendingDeps = {
  origin: string;
  siteName: string;
  secret: string;
  provider: ProviderInfo;
  posts: NewsletterPosts;
  audience: Pick<Audience, "unsubscribeToken" | "unsubscribe">;
  audit?: Pick<Audit, "record">;
  logger: Pick<Logger, "info" | "warn">;
  resolver?: DnsResolver;
  sesRegion?: string;
  /**
   * Account mail's domain, EMAIL_FROM's (mail. on yours): checked beside the
   * newsletter's, though nothing waits on it, since the provider refuses
   * mail from a domain it hasn't verified.
   */
  accountDomain?: string;
  /** The site's own addresses, for the pre-send check's broken links. */
  sitePaths?: () => Promise<Set<string>>;
  /** Counts a post's poll for its results (PRD 120). */
  polls?: Polls;
  now?: () => Date;
};

export function createSending(db: Database, deps: SendingDeps) {
  const {
    secret,
    provider,
    posts,
    audience,
    audit,
    logger,
    now = () => new Date(),
  } = deps;
  const origin = deps.origin.replace(/\/$/, "");
  const siteHost = new URL(origin).host;
  const resolver = deps.resolver ?? systemResolver();
  const polls = deps.polls ?? createPolls(db, { now });

  /* Tokens ------------------------------------------------------------ */

  const sign = (value: string) =>
    createHmac("sha256", secret)
      .update(`newsletter:${value}`)
      .digest("base64url")
      .slice(0, 16);
  const same = (a: string, b: string) =>
    a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const clickUrl = (deliveryId: string, position: number) =>
    `${origin}/l/${deliveryId}.${position}.${sign(`click:${deliveryId}:${position}`)}`;
  const pixelUrl = (deliveryId: string) =>
    `${origin}/l/o/${deliveryId}.${sign(`open:${deliveryId}`)}.gif`;
  const readClick = (token: string) => {
    const [deliveryId, position, signature] = token.split(".");
    if (!deliveryId || !position || !signature || !/^\d{1,4}$/.test(position))
      return null;
    return same(signature, sign(`click:${deliveryId}:${position}`))
      ? { deliveryId, position: Number(position) }
      : null;
  };
  /*
   * A poll answer's link (PRD 120): the delivery and the answer, signed, so
   * a click votes for that subscriber and no one else. It opens a page that
   * casts the vote, since a scanner fetching the link mustn't.
   */
  const voteUrl = (deliveryId: string, answerId: string) =>
    `${origin}/email/poll?token=${deliveryId}.${answerId}.${sign(`vote:${deliveryId}:${answerId}`)}`;
  const readVote = (token: string) => {
    const [deliveryId, answerId, signature, extra] = token.split(".");
    if (!deliveryId || !answerId || !signature || extra !== undefined)
      return null;
    return same(signature, sign(`vote:${deliveryId}:${answerId}`))
      ? { deliveryId, answerId }
      : null;
  };
  const readOpen = (token: string) => {
    const [deliveryId, signature] = token.replace(/\.gif$/, "").split(".");
    if (!deliveryId || !signature) return null;
    return same(signature, sign(`open:${deliveryId}`)) ? deliveryId : null;
  };

  /* Settings and the block --------------------------------------------- */

  async function block() {
    const saved = await readSettings(db);
    return blockReason({
      problem: provider.problem ?? (provider.transport ? null : "No provider"),
      kind: provider.kind,
      settings: saved.settings,
      dns: saved.dns,
    });
  }

  async function saveRow(values: Partial<typeof settingsTable.$inferInsert>) {
    await db
      .insert(settingsTable)
      .values({ id: settingsId, updatedAt: now(), ...values })
      .onConflictDoUpdate({
        target: settingsTable.id,
        set: { updatedAt: now(), ...values },
      });
  }

  const lookUp = (domain: string, dkimTokens: string[] | null) =>
    checkDomain({
      domain,
      provider: provider.kind,
      dkimTokens,
      sesRegion: deps.sesRegion,
      siteHost,
      resolver,
      now: now(),
    });

  /** Account mail's domain, when it isn't the newsletter's. */
  const accountDomainBeside = (newsletterDomain: string | undefined) =>
    deps.accountDomain && deps.accountDomain !== newsletterDomain
      ? deps.accountDomain
      : null;

  async function checkDns(): Promise<DnsCheck | null> {
    const { settings } = await readSettings(db);
    const mail = accountDomainBeside(settings.domain);
    // Both at once. Account mail's DKIM tokens (SES) aren't pasted in, so
    // SES's console checks those; a failed account check never holds up the
    // newsletter's, which sending waits on.
    const [check, accountDns] = await Promise.all([
      settings.domain ? lookUp(settings.domain, settings.dkimTokens) : null,
      mail ? lookUp(mail, null).catch(() => null) : null,
    ]);
    if (check || accountDns)
      await saveRow({
        ...(check ? { dns: check } : {}),
        ...(accountDns ? { accountDns } : {}),
      });
    return check;
  }

  /* Rendering ---------------------------------------------------------- */

  const frameOf = async (
    content: SendContent,
    settings: NewsletterSettings,
    referrals = false,
    design?: EmailDesign,
  ): Promise<EmailFrame> => ({
    siteName: deps.siteName,
    origin,
    webUrl: content.webPath ? absoluteUrl(origin, content.webPath) : null,
    upgradeUrl: absoluteUrl(origin, content.webPath ?? "/pricing"),
    postalAddress: settings.postalAddress,
    referrals,
    design: design ?? (await currentEmailDesign()),
  });
  /** A copy of the post as the email brand draws it (PRD 145). */
  const render = async (
    content: SendContent,
    copy: EmailCopy,
    settings: NewsletterSettings,
    referrals = false,
    design?: EmailDesign,
  ) =>
    renderNewsletterEmail(
      content.cards
        ? content
        : {
            ...content,
            cards: await emailCardsFor(
              [content.body, content.paidBody],
              content.design,
            ),
          },
      copy,
      await frameOf(content, settings, referrals, design),
    );

  /** Every distinct link a send's copies have, in order, numbered. */
  async function linkList(content: SendContent, settings: NewsletterSettings) {
    const all = [
      ...(await render(content, "full", settings)).links,
      ...(content.access
        ? (await render(content, "free", settings)).links
        : []),
    ];
    return [...new Set(all)];
  }

  /** A link to the site, tagged so the visit is traced to the post. */
  function tagged(url: string, slug: string, position: number) {
    try {
      const parsed = new URL(url);
      if (parsed.host !== siteHost) return url;
      if (!parsed.searchParams.has("utm_source")) {
        parsed.searchParams.set("utm_source", "newsletter");
        parsed.searchParams.set("utm_medium", "email");
        parsed.searchParams.set("utm_campaign", slug);
        parsed.searchParams.set("utm_content", `link-${position + 1}`);
      }
      return parsed.toString();
    } catch {
      return url;
    }
  }

  /* Starting a send: who gets it, in one transaction ------------------- */

  /** Writes a send's numbered links; ones it already has keep their place. */
  async function saveLinks(tx: Db, sendId: string, urls: string[]) {
    if (!urls.length) return;
    const known = await tx
      .select({ url: links.url, position: links.position })
      .from(links)
      .where(eq(links.sendId, sendId));
    const have = new Set(known.map((link) => link.url));
    let next = known.reduce((top, link) => Math.max(top, link.position + 1), 0);
    const fresh = urls.filter((url) => !have.has(url));
    if (fresh.length)
      await tx
        .insert(links)
        .values(
          fresh.map((url) => ({
            id: crypto.randomUUID(),
            sendId,
            url,
            position: next++,
          })),
        )
        .onConflictDoNothing();
  }

  /**
   * Turns the oldest queued broadcast into its deliveries: claimed, its
   * recipients written once each (ON CONFLICT DO NOTHING) and its links
   * numbered, all or nothing. A subject line test splits the recipients
   * here: half the sample gets each subject, and the rest are held until
   * the winner is known.
   */
  async function startQueued() {
    let started = 0;
    for (;;) {
      const done = await db.transaction(async (tx) => {
        const [send] = await tx
          .select()
          .from(sends)
          .where(and(eq(sends.status, "queued"), eq(sends.kind, "broadcast")))
          .orderBy(asc(sends.createdAt))
          .limit(1)
          .for("update", { skipLocked: true });
        if (!send) return false;
        const content = send.content as SendContent;
        const { settings } = await readSettings(tx);
        const { recipients } = await recipientsOf(
          tx,
          send.segment as never,
          content.access?.rule ?? null,
        );
        const at = now();
        const test = content.subjectB ? testStateOf(send.subjectTest) : null;
        const split = test
          ? splitForTest(send.id, recipients, test.sample)
          : null;
        const testing = !!split && split.arm > 0;
        const groups: {
          rows: typeof recipients;
          status: "queued" | "held";
          variant: "a" | "b" | null;
        }[] =
          testing && split
            ? [
                { rows: split.a, status: "queued", variant: "a" },
                { rows: split.b, status: "queued", variant: "b" },
                { rows: split.held, status: "held", variant: null },
              ]
            : [{ rows: recipients, status: "queued", variant: null }];
        for (const group of groups)
          for (let index = 0; index < group.rows.length; index += 1000) {
            const chunk = group.rows.slice(index, index + 1000);
            await tx
              .insert(deliveries)
              .values(
                chunk.map((recipient) => ({
                  id: crypto.randomUUID(),
                  sendId: send.id,
                  subscriberId: recipient.subscriberId,
                  email: recipient.email,
                  copy: recipient.copy,
                  status: group.status,
                  variant: group.variant,
                })),
              )
              .onConflictDoNothing();
          }
        await saveLinks(tx, send.id, await linkList(content, settings));
        const state: SubjectTestState | null = test
          ? {
              ...test,
              arm: split?.arm ?? 0,
              decideAt: testing
                ? new Date(
                    at.getTime() + test.waitHours * 60 * 60 * 1000,
                  ).toISOString()
                : null,
              skipped: testing ? null : tooSmallToSplit,
            }
          : null;
        await tx
          .update(sends)
          .set({
            status: "sending",
            startedAt: at,
            recipients: recipients.length,
            ...(state ? { subjectTest: state } : {}),
          })
          .where(eq(sends.id, send.id));
        return true;
      });
      if (!done) break;
      started += 1;
    }
    return started;
  }

  /* Delivering --------------------------------------------------------- */

  /** Today's cap left under the warm-up, or null for none. */
  async function warmupLeft(saved: Awaited<ReturnType<typeof readSettings>>) {
    if (!saved.settings.warmup) return null;
    const started = saved.warmupStartedAt;
    const day = started
      ? Math.floor((now().getTime() - started.getTime()) / dayMs)
      : 0;
    const cap = warmupCap(day);
    if (cap === null) return null;
    return Math.max(0, cap - (await sentToday()));
  }

  async function sentToday() {
    const start = new Date(now());
    start.setUTCHours(0, 0, 0, 0);
    // Every delivery is a broadcast's or a welcome email's: test sends
    // store none.
    const [row] = await db
      .select({ value: count() })
      .from(deliveries)
      .where(gte(deliveries.sentAt, start));
    return row?.value ?? 0;
  }

  /**
   * Claims up to `limit` due deliveries of sending broadcasts, soft
   * bounces due again of broadcasts already marked sent, and welcome
   * emails whose delay is up while their email is on. Deliveries a subject
   * line test holds back aren't due until it decides.
   */
  async function claim(limit: number) {
    const batchId = crypto.randomUUID();
    const result = await db.execute<{ id: string }>(sql`
      update ${deliveries} set
        status = 'sending',
        claimed_at = ${now()},
        batch_id = ${batchId},
        attempts = ${deliveries.attempts} + 1
      where ${deliveries.id} in (
        select d.id from ${deliveries} d
        join ${sends} s on s.id = d.send_id
        where (
            (s.kind = 'broadcast' and (
              (s.status = 'sending' and d.status in ('queued', 'retry'))
              or (s.status = 'sent' and d.status = 'retry')
            ))
            or (s.kind = 'welcome' and s.status = 'sending'
              and d.status in ('queued', 'retry'))
          )
          and (d.next_attempt_at is null or d.next_attempt_at <= ${now()})
        -- Welcome emails first: a few a day, each due soon after someone
        -- confirms, so a big broadcast under a warm-up cap doesn't hold
        -- them past the point they're skipped as late.
        order by (s.kind = 'welcome') desc, s.created_at, d.id
        limit ${limit}
        for update of d skip locked
      )
      returning ${deliveries.id}`);
    const ids = result.rows.map((row) => row.id);
    if (!ids.length) return { batchId, rows: [] as DeliveryRow[] };
    const rows = await db
      .select()
      .from(deliveries)
      .where(inArray(deliveries.id, ids));
    return { batchId, rows };
  }

  /**
   * Batches whose call was interrupted. With an idempotent provider they
   * go again under the same key (a repeat sends nothing); otherwise no one
   * can tell whether they went, so they're marked failed, not sent twice.
   */
  async function staleBatches() {
    const old = new Date(now().getTime() - staleMs);
    const rows = await db
      .select()
      .from(deliveries)
      .where(
        and(eq(deliveries.status, "sending"), lt(deliveries.claimedAt, old)),
      );
    const byBatch = new Map<string, DeliveryRow[]>();
    for (const row of rows) {
      const list = byBatch.get(row.batchId ?? "") ?? [];
      list.push(row);
      byBatch.set(row.batchId ?? "", list);
    }
    return byBatch;
  }

  type Cached = {
    send: SendRow;
    content: SendContent;
    positions: Map<string, number>;
  };

  /**
   * A delivery's subject: its arm's in a subject line test's sample, the
   * winner's for everyone after, otherwise the one subject.
   */
  function subjectFor(row: DeliveryRow, entry: Cached) {
    if (!entry.content.subjectB) return entry.content.subject;
    return armSubject(
      entry.content,
      row.variant ?? testStateOf(entry.send.subjectTest)?.winner,
    );
  }

  async function sendBatch(
    batchId: string,
    rows: DeliveryRow[],
    cache: Map<string, Cached>,
    rendered: Map<string, RenderedEmail>,
    settings: NewsletterSettings,
    { again = false, referrals = false } = {},
  ) {
    const transport = provider.transport;
    if (!transport || !rows.length) return { sent: 0, failed: 0 };
    // Unsubscribed, deleted or suppressed since the send began: skipped.
    // An interrupted batch going again under its key skips no one: the
    // provider refuses a key whose messages changed, and a repeat of the
    // same messages sends nothing.
    const emails = rows.map((row) => row.email);
    const [current, suppressed] = await Promise.all([
      db
        .select({ id: subscribers.id, status: subscribers.status })
        .from(subscribers)
        .where(
          inArray(
            subscribers.id,
            rows.map((row) => row.subscriberId ?? ""),
          ),
        ),
      db
        .select({ email: suppressions.email })
        .from(suppressions)
        .where(inArray(suppressions.email, emails)),
    ]);
    const confirmed = new Set(
      current.filter((row) => row.status === "confirmed").map((row) => row.id),
    );
    const blocked = new Set(suppressed.map((row) => row.email));
    const skip = rows.filter(
      (row) =>
        !row.subscriberId ||
        (!again &&
          (!confirmed.has(row.subscriberId) || blocked.has(row.email))),
    );
    if (skip.length)
      await db
        .update(deliveries)
        .set({ status: "skipped", claimedAt: null })
        .where(
          inArray(
            deliveries.id,
            skip.map((row) => row.id),
          ),
        );
    const going = rows.filter((row) => !skip.includes(row));
    if (!going.length) return { sent: 0, failed: 0 };

    const outgoing: OutgoingEmail[] = [];
    for (const row of going) {
      let entry = cache.get(row.sendId);
      if (!entry) {
        const [send] = await db
          .select()
          .from(sends)
          .where(eq(sends.id, row.sendId));
        const linkRows = await db
          .select({ url: links.url, position: links.position })
          .from(links)
          .where(eq(links.sendId, row.sendId));
        entry = {
          send: send as SendRow,
          content: (send as SendRow).content as SendContent,
          positions: new Map(linkRows.map((link) => [link.url, link.position])),
        };
        cache.set(row.sendId, entry);
      }
      // A held reader released by a subject test decided since this run
      // read the send (on this server or another): read its winner again,
      // or they'd get the first subject whichever won.
      const test = testStateOf(entry.send.subjectTest);
      if (!row.variant && test && test.arm > 0 && !test.winner) {
        const [fresh] = await db
          .select({ subjectTest: sends.subjectTest })
          .from(sends)
          .where(eq(sends.id, row.sendId));
        entry.send = { ...entry.send, subjectTest: fresh?.subjectTest ?? null };
      }
      const copy = row.copy as EmailCopy;
      const key = `${row.sendId}:${copy}`;
      let email = rendered.get(key);
      if (!email) {
        email = await render(entry.content, copy, settings, referrals);
        rendered.set(key, email);
      }
      const token = audience.unsubscribeToken(row.subscriberId as string);
      const positions = entry.positions;
      const answers = entry.content.poll?.answers ?? [];
      const filled = fillEmail(email, {
        vote: (index) => {
          const answer = answers[index];
          return answer ? voteUrl(row.id, answer.id) : origin;
        },
        link: (index) => {
          const url = email.links[index] ?? origin;
          const position = positions.get(url);
          return position === undefined ? url : clickUrl(row.id, position);
        },
        unsubscribe: `${origin}/email/unsubscribe?token=${token}`,
        preferences: `${origin}/email/preferences?token=${token}`,
        referrals: `${origin}/email/referrals?token=${token}`,
        pixel: pixelUrl(row.id),
      });
      outgoing.push({
        from: fromAddress(settings, deps.siteName),
        to: row.email,
        ...(settings.replyTo ? { replyTo: settings.replyTo } : {}),
        subject: subjectFor(row, entry),
        html: filled.html,
        text: filled.text,
        headers: {
          "List-Unsubscribe": `<${origin}/api/audience/unsubscribe/one-click?token=${token}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          "List-Id": `${deps.siteName.replace(/[<>"\r\n]/g, "")} <newsletter.${settings.domain || siteHost}>`,
        },
        deliveryId: row.id,
        stream: "newsletter",
      });
    }

    const at = now();
    const backoff = (attempts: number) =>
      new Date(at.getTime() + Math.min(60, 2 ** attempts) * 60_000);
    try {
      const results = await transport.send(outgoing, batchId);
      // Each delivery's outcome, written for the whole batch at once.
      const outcomes = going.map((row, index) => {
        const result = results[index];
        if (result?.ok)
          return sql`(${row.id}::text, 'sent'::text, ${result.id}::text, ${at.toISOString()}::timestamptz, null::timestamptz, null::text)`;
        const retry = !!result?.retry && row.attempts < maxAttempts;
        const error = (result ? result.error : "No answer").slice(0, 300);
        return sql`(${row.id}::text, ${retry ? "retry" : "failed"}::text, null::text, null::timestamptz, ${retry ? backoff(row.attempts).toISOString() : null}::timestamptz, ${error}::text)`;
      });
      if (outcomes.length)
        await db.execute(sql`
          update ${deliveries} set
            status = v.status,
            provider_id = coalesce(v.provider_id, ${deliveries.providerId}),
            sent_at = coalesce(v.sent_at, ${deliveries.sentAt}),
            next_attempt_at = v.next_attempt_at,
            claimed_at = null,
            error = v.error
          from (values ${sql.join(outcomes, sql`, `)})
            as v(id, status, provider_id, sent_at, next_attempt_at, error)
          where ${deliveries.id} = v.id`);
      const sent = going.filter((_, index) => results[index]?.ok).length;
      const failed = going.filter((row, index) => {
        const result = results[index];
        return !result?.ok && !(result?.retry && row.attempts < maxAttempts);
      }).length;
      return { sent, failed };
    } catch (error) {
      const retry = error instanceof TransportError ? error.retry : true;
      const message = (
        error instanceof Error ? error.message : "Send failed"
      ).slice(0, 300);
      const again = going.filter((row) => retry && row.attempts < maxAttempts);
      const gone = going.filter((row) => !again.includes(row));
      if (again.length)
        await db
          .update(deliveries)
          .set({
            status: "retry",
            nextAttemptAt: backoff(again[0]?.attempts ?? 1),
            claimedAt: null,
            error: message,
          })
          .where(
            inArray(
              deliveries.id,
              again.map((row) => row.id),
            ),
          );
      if (gone.length)
        await db
          .update(deliveries)
          .set({ status: "failed", claimedAt: null, error: message })
          .where(
            inArray(
              deliveries.id,
              gone.map((row) => row.id),
            ),
          );
      logger.warn(
        { batchId, retry, error: message },
        "A newsletter batch failed",
      );
      return { sent: 0, failed: gone.length };
    }
  }

  /** Sends what's due, within the warm-up's cap and unless paused. */
  async function deliver() {
    const totals = { sent: 0, failed: 0 };
    if (!provider.transport) return totals;
    const saved = await readSettings(db);
    if (saved.paused) return totals;
    const cache = new Map<string, Cached>();
    const rendered = new Map<string, RenderedEmail>();

    for (const [batchId, rows] of await staleBatches()) {
      if (provider.transport.idempotent && batchId) {
        const done = await sendBatch(
          batchId,
          rows,
          cache,
          rendered,
          saved.settings,
          { again: true, referrals: saved.referralsOn },
        );
        totals.sent += done.sent;
        totals.failed += done.failed;
      } else {
        await db
          .update(deliveries)
          .set({
            status: "failed",
            claimedAt: null,
            error:
              "The server stopped mid-send, so it isn't known whether this went. Not sent again, so no one gets it twice.",
          })
          .where(
            inArray(
              deliveries.id,
              rows.map((row) => row.id),
            ),
          );
        totals.failed += rows.length;
      }
    }

    let left = await warmupLeft(saved);
    for (let batch = 0; batch < batchesPerTick; batch += 1) {
      const size = Math.min(
        newsletterLimits.batchSize,
        left ?? Number.MAX_SAFE_INTEGER,
      );
      if (size <= 0) break;
      const { batchId, rows } = await claim(size);
      if (!rows.length) break;
      if (!saved.warmupStartedAt) {
        await saveRow({ warmupStartedAt: now() });
        saved.warmupStartedAt = now();
      }
      const done = await sendBatch(
        batchId,
        rows,
        cache,
        rendered,
        saved.settings,
        { referrals: saved.referralsOn },
      );
      totals.sent += done.sent;
      totals.failed += done.failed;
      if (left !== null) left -= rows.length;
    }
    return totals;
  }

  /**
   * Broadcasts with nothing left to send are sent. A welcome email's send
   * stays open while the email is on.
   */
  async function finishSends() {
    const finished = await db
      .update(sends)
      .set({ status: "sent", finishedAt: now() })
      .where(
        and(
          eq(sends.status, "sending"),
          eq(sends.kind, "broadcast"),
          sql`not exists (select 1 from ${deliveries} d where d.send_id = ${sends.id} and d.status in ('queued','retry','sending','held'))`,
        ),
      )
      .returning({ id: sends.id });
    return finished.length;
  }

  /** Clickers by subject: recipients who clicked, scanners left out. */
  async function clickersOf(tx: Db, sendId: string) {
    const rows = await tx
      .select({
        variant: deliveries.variant,
        value: sql<number>`count(distinct ${clicks.deliveryId})::int`,
      })
      .from(clicks)
      .innerJoin(deliveries, eq(deliveries.id, clicks.deliveryId))
      .where(
        and(
          eq(deliveries.sendId, sendId),
          eq(clicks.machine, false),
          inArray(deliveries.variant, [...subjectVariants]),
        ),
      )
      .groupBy(deliveries.variant);
    const found = new Map(rows.map((row) => [row.variant, row.value]));
    return { a: found.get("a") ?? 0, b: found.get("b") ?? 0 };
  }

  /**
   * Subject line tests whose wait is over and whose sample has all gone:
   * the subject with more clickers goes to everyone held back. Decided
   * once, under the send's row lock, so a second replica changes nothing.
   */
  async function decideTests() {
    const due = await db
      .select({ id: sends.id })
      .from(sends)
      .where(
        and(
          eq(sends.kind, "broadcast"),
          eq(sends.status, "sending"),
          sql`${sends.subjectTest}->>'winner' is null`,
          sql`${sends.subjectTest}->>'skipped' is null`,
          sql`(${sends.subjectTest}->>'decideAt')::timestamptz <= ${now()}`,
          sql`not exists (select 1 from ${deliveries} d where d.send_id = ${sends.id} and d.variant is not null and d.status in ('queued','retry','sending'))`,
        ),
      );
    let decided = 0;
    for (const { id } of due) {
      const outcome = await db.transaction(async (tx) => {
        const [send] = await tx
          .select()
          .from(sends)
          .where(eq(sends.id, id))
          .for("update");
        const state = testStateOf(send?.subjectTest);
        if (send?.status !== "sending" || !state || state.winner) return null;
        const clickers = await clickersOf(tx, id);
        const winner = pickWinner(clickers);
        // The rest keep no variant, so the arms stay the sample's: the
        // send's winner says which subject they get.
        await tx
          .update(deliveries)
          .set({ status: "queued" })
          .where(and(eq(deliveries.sendId, id), eq(deliveries.status, "held")));
        const next: SubjectTestState = {
          ...state,
          winner,
          clickers,
          decidedAt: now().toISOString(),
        };
        await tx
          .update(sends)
          .set({ subjectTest: next })
          .where(eq(sends.id, id));
        return { send, winner, clickers };
      });
      if (!outcome) continue;
      decided += 1;
      const content = outcome.send.content as SendContent;
      await audit?.record({
        ...newsletterActor,
        action: "newsletter.subject_test_decided",
        targetType: "newsletter_send",
        targetId: id,
        targetLabel: content.title,
        details: {
          postId: outcome.send.postId,
          winner: outcome.winner,
          subject: armSubject(content, outcome.winner),
          clickers: outcome.clickers,
        },
      });
    }
    return decided;
  }

  async function sendStarted(
    send: SendRow,
    post: PostRow,
    actor: { actorId: string; actorEmail: string } = newsletterActor,
  ) {
    await audit?.record({
      ...actor,
      action:
        send.status === "paused"
          ? "newsletter.send_paused"
          : "newsletter.send_started",
      targetType: "newsletter_send",
      targetId: send.id,
      targetLabel: post.title,
      details: {
        postId: post.id,
        ...(send.pausedReason ? { reason: send.pausedReason } : {}),
      },
    });
  }

  /* Complaints and the pause ------------------------------------------- */

  async function pauseIfComplaining(sendId: string) {
    const [row] = await db
      .select({
        kind: sends.kind,
        sent: deliveryCounts.sent,
        complaints: deliveryCounts.complaints,
      })
      .from(deliveries)
      .innerJoin(sends, eq(sends.id, deliveries.sendId))
      .where(eq(deliveries.sendId, sendId))
      .groupBy(sends.kind);
    // A welcome email's send goes on for months, one reader at a time: its
    // first complaint would be 100% of one. It pauses everything only once
    // it has gone to enough people for the rate to mean something.
    if (row?.kind === "welcome" && row.sent < welcomeComplaintMinimum)
      return false;
    const rate = complaintRate(row?.complaints ?? 0, row?.sent ?? 0);
    if (rate < complaintRates.ceiling) return false;
    const saved = await readSettings(db);
    if (saved.paused) return false;
    const reason = `Spam complaints reached ${(rate * 100).toFixed(2)}% of a send, past the 0.3% ceiling Gmail and Yahoo allow. Sending is paused: check who's on the list and what they signed up for before resuming.`;
    await saveRow({ pausedAt: now(), pausedReason: reason });
    await audit?.record({
      ...newsletterActor,
      action: "newsletter.send_paused",
      targetType: "newsletter_send",
      targetId: sendId,
      details: { reason, rate },
    });
    logger.warn({ sendId, rate }, "Newsletter sending paused for complaints");
    return true;
  }

  async function suppress(
    email: string,
    reason: SuppressionReason,
    detail: string,
    createdBy: string | null = null,
  ) {
    await db
      .insert(suppressions)
      .values({
        email: email.toLowerCase(),
        reason,
        detail,
        createdBy,
        createdAt: now(),
      })
      .onConflictDoNothing();
  }

  /* Results ------------------------------------------------------------ */

  /** A broadcast's subject line test as it ran, for its results. */
  async function testResults(
    send: SendRow,
  ): Promise<SubjectTestResults | null> {
    const state = testStateOf(send.subjectTest);
    if (!state) return null;
    const content = send.content as SendContent;
    const [rows, clickers] = await Promise.all([
      db
        .select({
          variant: deliveries.variant,
          sent: deliveryCounts.sent,
          opens: sql<number>`count(*) filter (where ${deliveries.openedAt} is not null)::int`,
          held: sql<number>`count(*) filter (where ${deliveries.status} = 'held')::int`,
        })
        .from(deliveries)
        .where(eq(deliveries.sendId, send.id))
        .groupBy(deliveries.variant),
      clickersOf(db, send.id),
    ]);
    // Only the sample carries a variant, so these are the sample's numbers.
    // Once decided, the clickers are the ones that decided it.
    const counted = state.clickers ?? clickers;
    const armOf = (variant: "a" | "b") => {
      const row = rows.find((found) => found.variant === variant);
      return {
        variant,
        subject: armSubject(content, variant),
        sent: row?.sent ?? 0,
        clickers: counted[variant],
        opens: row?.opens ?? 0,
      };
    };
    return {
      sample: state.sample,
      waitHours: state.waitHours,
      arms: state.skipped ? [] : [armOf("a"), armOf("b")],
      held: rows.reduce((sum, row) => sum + row.held, 0),
      decideAt: state.decideAt,
      winner: state.winner,
      decidedAt: state.decidedAt,
      skipped: state.skipped,
    };
  }

  async function results(postId: string): Promise<PostResults> {
    const post = await posts.row(postId);
    const send = (await broadcastsOf(db, [postId])).get(postId);
    const summary = send
      ? ((await summariesOf(db, [send])).get(send.id) ?? null)
      : null;
    const kept = readPoll(post.poll);
    const [[newSubscribers], revenue, poll] = await Promise.all([
      db
        .select({ value: count() })
        .from(subscribers)
        .where(
          and(
            eq(subscribers.utmSource, "newsletter"),
            eq(subscribers.utmCampaign, post.slug),
          ),
        ),
      campaignRevenue(db, post.slug),
      kept ? polls.tally(kept, { people: false, via: true }) : null,
    ]);
    if (!send)
      return {
        send: null,
        delivered: 0,
        bounced: 0,
        complaints: 0,
        complaintRate: 0,
        unsubscribes: 0,
        opens: { total: 0, machine: 0 },
        clicks: { total: 0, unique: 0, links: [] },
        newSubscribers: newSubscribers?.value ?? 0,
        subjectTest: null,
        revenue,
        poll,
      };
    const [totals] = await db
      .select({
        sent: deliveryCounts.sent,
        delivered: deliveryCounts.delivered,
        bounced: deliveryCounts.bounced,
        complaints: deliveryCounts.complaints,
        unsubscribes: sql<number>`count(*) filter (where ${deliveries.unsubscribedAt} is not null)::int`,
        opens: sql<number>`count(*) filter (where ${deliveries.openedAt} is not null)::int`,
        machine: sql<number>`count(*) filter (where ${deliveries.openedAt} is not null and ${deliveries.machineOpen})::int`,
      })
      .from(deliveries)
      .where(eq(deliveries.sendId, send.id));
    const perLink = await db
      .select({
        url: links.url,
        position: links.position,
        total: sql<number>`count(${clicks.id}) filter (where not ${clicks.machine})::int`,
        unique: sql<number>`count(distinct ${clicks.deliveryId}) filter (where not ${clicks.machine})::int`,
      })
      .from(links)
      .leftJoin(clicks, eq(clicks.linkId, links.id))
      .where(eq(links.sendId, send.id))
      .groupBy(links.url, links.position)
      .orderBy(asc(links.position));
    const [unique] = await db
      .select({
        value: sql<number>`count(distinct ${clicks.deliveryId})::int`,
      })
      .from(clicks)
      .innerJoin(links, eq(links.id, clicks.linkId))
      .where(and(eq(links.sendId, send.id), eq(clicks.machine, false)));
    return {
      send: summary,
      delivered: totals?.delivered ?? 0,
      bounced: totals?.bounced ?? 0,
      complaints: totals?.complaints ?? 0,
      complaintRate: complaintRate(totals?.complaints ?? 0, totals?.sent ?? 0),
      unsubscribes: totals?.unsubscribes ?? 0,
      opens: { total: totals?.opens ?? 0, machine: totals?.machine ?? 0 },
      clicks: {
        total: perLink.reduce((sum, link) => sum + link.total, 0),
        unique: unique?.value ?? 0,
        links: perLink.map(({ url, total, unique: people }) => ({
          url,
          total,
          unique: people,
        })),
      },
      newSubscribers: newSubscribers?.value ?? 0,
      subjectTest: await testResults(send),
      revenue,
      poll,
    };
  }

  /** A copy filled as a test fills it: links untracked, no pixel. */
  const fillTest = (email: RenderedEmail) => {
    const filled = fillEmail(email, {
      vote: () => `${origin}/email/poll?test=1`,
      link: (index) => email.links[index] ?? origin,
      unsubscribe: `${origin}/email/unsubscribe`,
      preferences: `${origin}/email/preferences`,
      referrals: `${origin}/email/referrals`,
      pixel: "",
    });
    return { html: withoutPixel(filled.html), text: filled.text };
  };

  /**
   * Test emails to the given addresses, from `content` as a send would
   * render it: each subject with the whole post, and the copy that stops
   * at the break when it has one. Its links aren't tracked.
   */
  async function sendTests(
    content: SendContent,
    to: string[],
    settings: NewsletterSettings,
    referrals: boolean,
  ) {
    const transport = provider.transport;
    if (!transport)
      throw new HTTPException(400, {
        message: provider.problem ?? "Choose a sending provider first.",
        cause: { code: "SENDING_BLOCKED" },
      });
    const subjects = [
      { label: "", subject: content.subject },
      ...(content.subjectB
        ? [{ label: ", second subject", subject: content.subjectB }]
        : []),
    ];
    const copies: EmailCopy[] = content.access ? ["full", "free"] : ["full"];
    const outgoing: OutgoingEmail[] = [];
    for (const copy of copies) {
      const filled = fillTest(await render(content, copy, settings, referrals));
      for (const { label, subject } of copy === "full"
        ? subjects
        : subjects.slice(0, 1))
        for (const address of to)
          outgoing.push({
            from: fromAddress(settings, deps.siteName),
            to: address,
            ...(settings.replyTo ? { replyTo: settings.replyTo } : {}),
            subject: `[Test${copy === "free" ? ", free copy" : label}] ${subject}`,
            html: filled.html,
            text: filled.text,
            headers: {},
            stream: "newsletter",
          });
    }
    const results = await transport.send(outgoing, crypto.randomUUID());
    const failed = results.find((result) => !result.ok);
    if (failed && !failed.ok)
      throw new HTTPException(502, {
        message: `The test didn't send: ${failed.error}`,
      });
    return { sentTo: to };
  }

  /** The test list's settings, refused without a domain. */
  async function testSettings() {
    if (!provider.transport)
      throw new HTTPException(400, {
        message: provider.problem ?? "Choose a sending provider first.",
        cause: { code: "SENDING_BLOCKED" },
      });
    const saved = await readSettings(db);
    if (!saved.settings.domain)
      throw new HTTPException(400, {
        message:
          "Choose a sending domain, like news.example.com, in Sending settings.",
        cause: { code: "SENDING_BLOCKED" },
      });
    return saved;
  }

  /** A test of any content (a post, a welcome email) to the admin and the test list. */
  async function testContent(content: SendContent, adminEmail: string) {
    const saved = await testSettings();
    const to = [
      ...new Set([adminEmail.toLowerCase(), ...saved.settings.testEmails]),
    ];
    return sendTests(content, to, saved.settings, saved.referralsOn);
  }

  return {
    block,
    testContent,
    /** A test of sample content to one address alone (Admin → Emails). */
    async testTo(content: SendContent, to: string) {
      const saved = await testSettings();
      return sendTests(content, [to], saved.settings, saved.referralsOn);
    },
    /**
     * A copy as subscribers get it, filled as a test fills it: the post
     * editor's preview and Admin → Emails' (PRD 145), in the brand's
     * design or the one given.
     */
    async previewHtml(
      content: SendContent,
      copy: EmailCopy,
      design?: EmailDesign,
    ) {
      const saved = await readSettings(db);
      const email = await render(
        content,
        content.access ? copy : "full",
        saved.settings,
        saved.referralsOn,
        design,
      );
      return { subject: content.subject, html: fillTest(email).html };
    },
    checkDns,
    results,
    suppress,
    sendStarted,
    /** Writes a send's links for its content, as a send would number them. */
    async prepareLinks(tx: Db, sendId: string, content: SendContent) {
      const { settings } = await readSettings(tx);
      await saveLinks(tx, sendId, await linkList(content, settings));
    },

    /**
     * One run of the queue: due schedules, new sends, subject line tests
     * that can decide, due batches, finished sends.
     */
    async tick() {
      const published = await posts.publishDue((send, post) =>
        sendStarted(send, post),
      );
      const started = await startQueued();
      const decided = await decideTests();
      const delivered = await deliver();
      const finished = await finishSends();
      return { published, started, decided, ...delivered, finished };
    },

    /* Settings ---------------------------------------------------------- */

    async overview(): Promise<SendingOverview> {
      const since = new Date(now().getTime() - 30 * dayMs);
      const [saved, [health], reasons, blocked, today] = await Promise.all([
        readSettings(db),
        db
          .select({
            sent: deliveryCounts.sent,
            delivered: deliveryCounts.delivered,
            bounced: deliveryCounts.bounced,
            complaints: deliveryCounts.complaints,
          })
          .from(deliveries)
          .where(gte(deliveries.sentAt, since)),
        db
          .select({ reason: suppressions.reason, value: count() })
          .from(suppressions)
          .groupBy(suppressions.reason),
        block(),
        sentToday(),
      ]);
      const rate = complaintRate(health?.complaints ?? 0, health?.sent ?? 0);
      const accountDomain = accountDomainBeside(saved.settings.domain);
      const account = {
        domain: accountDomain,
        dns:
          accountDomain && saved.accountDns?.domain === accountDomain
            ? saved.accountDns
            : null,
      };
      const day = saved.warmupStartedAt
        ? Math.floor(
            (now().getTime() - saved.warmupStartedAt.getTime()) / dayMs,
          )
        : null;
      return {
        provider: {
          kind: provider.kind,
          ready: !!provider.transport && !provider.problem,
          problem: provider.problem,
          webhook: provider.webhook,
          webhookUrl: `${origin}/api/newsletter/webhooks/${provider.kind === "ses" ? "ses" : "resend"}`,
        },
        settings: saved.settings,
        siteName: deps.siteName,
        dns: saved.dns,
        account,
        blocked,
        warmup: {
          on: saved.settings.warmup,
          day,
          cap: saved.settings.warmup ? warmupCap(day ?? 0) : null,
          sentToday: today,
        },
        health: {
          sent: health?.sent ?? 0,
          delivered: health?.delivered ?? 0,
          bounced: health?.bounced ?? 0,
          complaints: health?.complaints ?? 0,
          complaintRate: rate,
          paused: saved.paused
            ? { at: saved.paused.at.toISOString(), reason: saved.paused.reason }
            : null,
          warning:
            rate >= complaintRates.target
              ? `Complaints are at ${(rate * 100).toFixed(2)}% over 30 days, past Gmail and Yahoo's 0.1% target. Sending pauses at 0.3%.`
              : null,
        },
        suppressions: Object.fromEntries(
          suppressionReasons.map((reason) => [
            reason,
            reasons.find((row) => row.reason === reason)?.value ?? 0,
          ]),
        ) as SendingOverview["suppressions"],
      };
    },

    async saveSettings(actorId: string, input: NewsletterSettingsInput) {
      const before = (await readSettings(db)).settings;
      const settings = newsletterSettingsSchema.parse(input);
      const domainChanged =
        before.domain !== settings.domain ||
        before.dkimTokens.join() !== settings.dkimTokens.join();
      await saveRow({
        settings,
        updatedBy: actorId,
        // A new domain's records are checked again before anything sends.
        ...(domainChanged ? { dns: null } : {}),
      });
      if (domainChanged && settings.domain) await checkDns().catch(() => null);
      return settings;
    },

    /** Resumes sending after a complaint pause. */
    async resumeSending() {
      await saveRow({ pausedAt: null, pausedReason: null });
    },

    /* Sends ------------------------------------------------------------- */

    async cancelSend(postId: string) {
      const send = (await broadcastsOf(db, [postId])).get(postId);
      if (!send || !["queued", "sending", "paused"].includes(send.status))
        throw new HTTPException(400, { message: "There's no send to cancel." });
      await db.transaction(async (tx) => {
        await tx
          .update(sends)
          .set({ status: "cancelled", finishedAt: now() })
          .where(eq(sends.id, send.id));
        await tx
          .update(deliveries)
          .set({ status: "skipped" })
          .where(
            and(
              eq(deliveries.sendId, send.id),
              inArray(deliveries.status, ["queued", "retry", "held"]),
            ),
          );
      });
      return send;
    },

    /** Resumes a paused send, once nothing blocks it. */
    async resumeSend(postId: string) {
      const send = (await broadcastsOf(db, [postId])).get(postId);
      if (send?.status !== "paused")
        throw new HTTPException(400, { message: "This send isn't paused." });
      const blocked = await block();
      if (blocked)
        throw new HTTPException(400, {
          message: blocked,
          cause: { code: "SENDING_BLOCKED" },
        });
      if (!send.startedAt) await posts.refreshUnstarted(send);
      await db
        .update(sends)
        .set({
          status: send.startedAt ? "sending" : "queued",
          pausedReason: null,
        })
        .where(eq(sends.id, send.id));
      return send;
    },

    /* The pre-send check and the test send ------------------------------ */

    async presend(postId: string): Promise<PresendCheck> {
      const post = await posts.row(postId);
      const content = await posts.contentOf(post);
      const { settings } = await readSettings(db);
      const full = await render(content, "full", settings);
      const free = content.access
        ? await render(content, "free", settings)
        : null;
      // Links to this site that go nowhere.
      const paths = deps.sitePaths
        ? await deps.sitePaths().catch(() => null)
        : null;
      const brokenLinks = paths
        ? full.links
            .map((url) => {
              try {
                return new URL(url);
              } catch {
                return null;
              }
            })
            .filter((url): url is URL => !!url && url.host === siteHost)
            .filter((url) => {
              const path = url.pathname.replace(/\/+$/, "") || "/";
              return (
                !paths.has(path) &&
                path !== content.webPath &&
                !path.startsWith("/newsletter") &&
                path !== "/pricing"
              );
            })
            .map((url) => ({
              url: url.toString(),
              problem: "No page at this address",
            }))
        : [];
      return {
        issues: presendIssues({
          post: content,
          subject: subjectOf(post),
          rendered: full,
          postalAddress: settings.postalAddress,
          brokenLinks,
        }),
        bytes: Buffer.byteLength((free ?? full).html),
        links: full.links.length,
        images: full.images.length,
      };
    },

    /**
     * A test to the admin and the settings' test list: the whole post, and
     * the copy that stops at the break when it has one. Allowed before the
     * records pass; its links aren't tracked.
     */
    async testSend(postId: string, adminEmail: string) {
      const post = await posts.row(postId);
      return testContent(await posts.contentOf(post), adminEmail);
    },

    /* The provider's events --------------------------------------------- */

    /** Applies events for messages we sent; others change nothing. */
    async applyEvents(events: ProviderEvent[]) {
      let applied = 0;
      for (const event of events) {
        const [row] = await db
          .select()
          .from(deliveries)
          .where(eq(deliveries.providerId, event.providerId))
          .limit(1);
        if (!row) continue;
        applied += 1;
        if (event.kind === "delivered") {
          await db
            .update(deliveries)
            .set({
              deliveredAt: event.at,
              ...(row.status === "sent" ? { status: "delivered" } : {}),
            })
            .where(eq(deliveries.id, row.id));
        } else if (event.kind === "bounced") {
          const soft = !event.hard;
          const again = soft && row.attempts < newsletterLimits.softBounces;
          await db
            .update(deliveries)
            .set({
              status: again ? "retry" : "bounced",
              bounceKind: soft ? "soft" : "hard",
              bouncedAt: event.at,
              nextAttemptAt: again
                ? new Date(now().getTime() + 4 * 60 * 60 * 1000)
                : null,
              error: event.detail || null,
            })
            .where(eq(deliveries.id, row.id));
          if (!again) {
            await suppress(
              row.email,
              soft ? "soft_bounce" : "hard_bounce",
              event.detail,
            );
            await audit?.record({
              ...newsletterActor,
              action: "newsletter.suppression_added",
              targetType: "suppression",
              targetId: row.email,
              targetLabel: row.email,
              details: { reason: soft ? "soft_bounce" : "hard_bounce" },
            });
          }
        } else {
          await db
            .update(deliveries)
            .set({ status: "complained", complainedAt: event.at })
            .where(eq(deliveries.id, row.id));
          await suppress(row.email, "complaint", "Marked as spam");
          await audit?.record({
            ...newsletterActor,
            action: "newsletter.suppression_added",
            targetType: "suppression",
            targetId: row.email,
            targetLabel: row.email,
            details: { reason: "complaint" },
          });
          // A complaint is an unsubscribe too.
          if (row.subscriberId)
            await audience
              .unsubscribe(audience.unsubscribeToken(row.subscriberId))
              .catch(() => null);
          await pauseIfComplaining(row.sendId);
        }
      }
      return applied;
    },

    /** An unsubscribe from any link: the latest email in 30 days gets it. */
    async unsubscribed({ email, at }: { email: string; at: Date }) {
      const since = new Date(at.getTime() - 30 * dayMs);
      const [latest] = await db
        .select({ id: deliveries.id })
        .from(deliveries)
        .where(
          and(
            eq(deliveries.email, email.toLowerCase()),
            gte(deliveries.sentAt, since),
            isNull(deliveries.unsubscribedAt),
          ),
        )
        .orderBy(desc(deliveries.sentAt))
        .limit(1);
      if (latest)
        await db
          .update(deliveries)
          .set({ unsubscribedAt: at })
          .where(eq(deliveries.id, latest.id));
    },

    /* Tracking ---------------------------------------------------------- */

    /** Where a tracked link goes, after counting the click; null when the token is bad. */
    async click(token: string, visitor: { agent?: string; ip?: string }) {
      const parsed = readClick(token);
      if (!parsed) return null;
      const [found] = await db
        .select({
          linkId: links.id,
          url: links.url,
          sentAt: deliveries.sentAt,
          clickedAt: deliveries.clickedAt,
          slug: sql<string>`${sends.content}->>'slug'`,
        })
        .from(deliveries)
        .innerJoin(sends, eq(sends.id, deliveries.sendId))
        .innerJoin(
          links,
          and(
            eq(links.sendId, deliveries.sendId),
            eq(links.position, parsed.position),
          ),
        )
        .where(eq(deliveries.id, parsed.deliveryId));
      if (!found) return null;
      const at = now();
      const machine = byMachine(visitor.agent, found.sentAt, at);
      await db.insert(clicks).values({
        id: crypto.randomUUID(),
        linkId: found.linkId,
        deliveryId: parsed.deliveryId,
        machine,
        at,
      });
      if (!machine && !found.clickedAt)
        await db
          .update(deliveries)
          .set({ clickedAt: at })
          .where(eq(deliveries.id, parsed.deliveryId));
      return tagged(found.url, found.slug ?? "", parsed.position);
    },

    /**
     * Whose vote an email's poll link casts: the post, the subscriber and
     * the answer, with `machine` when a scanner seems to have followed it
     * (its user agent, or seconds after sending). Null for a bad token.
     */
    async voteFrom(token: string, visitor: { agent?: string }) {
      const parsed = readVote(token);
      if (!parsed) return null;
      const [found] = await db
        .select({
          subscriberId: deliveries.subscriberId,
          sentAt: deliveries.sentAt,
          postId: sends.postId,
        })
        .from(deliveries)
        .innerJoin(sends, eq(sends.id, deliveries.sendId))
        .where(eq(deliveries.id, parsed.deliveryId));
      if (!found?.subscriberId || !found.postId) return null;
      const machine = byMachine(visitor.agent, found.sentAt, now());
      return {
        postId: found.postId,
        subscriberId: found.subscriberId,
        answerId: parsed.answerId,
        machine,
      };
    },

    /** Counts an open; machine opens (Apple's proxy, scanners) are flagged. */
    async open(token: string, visitor: { agent?: string; ip?: string }) {
      const deliveryId = readOpen(token);
      if (!deliveryId) return;
      const [found] = await db
        .select({
          sentAt: deliveries.sentAt,
          opens: deliveries.opens,
          machineOpen: deliveries.machineOpen,
        })
        .from(deliveries)
        .where(eq(deliveries.id, deliveryId));
      if (!found) return;
      const at = now();
      const machine =
        appleProxy(visitor.ip) || byMachine(visitor.agent, found.sentAt, at);
      await db
        .update(deliveries)
        .set({
          opens: sql`${deliveries.opens} + 1`,
          openedAt: sql`coalesce(${deliveries.openedAt}, ${at})`,
          // Machine only while every open has looked like one.
          machineOpen:
            found.opens === 0 ? machine : found.machineOpen && machine,
        })
        .where(eq(deliveries.id, deliveryId));
    },

    /* Suppressions ------------------------------------------------------ */

    async suppressions(
      page = 1,
    ): Promise<{ suppressions: Suppression[]; total: number }> {
      const [rows, [total]] = await Promise.all([
        db
          .select()
          .from(suppressions)
          .orderBy(desc(suppressions.createdAt))
          .limit(newsletterLimits.pageSize)
          .offset((page - 1) * newsletterLimits.pageSize),
        db.select({ value: count() }).from(suppressions),
      ]);
      return {
        suppressions: rows.map((row) => ({
          email: row.email,
          reason: row.reason as SuppressionReason,
          detail: row.detail,
          createdAt: row.createdAt.toISOString(),
        })),
        total: total?.value ?? 0,
      };
    },

    async addSuppression(actorId: string, email: string, detail: string) {
      await suppress(email, "manual", detail, actorId);
    },

    /** Only an admin's own suppressions can be lifted: bounces and complaints are for good. */
    async removeSuppression(email: string) {
      const [row] = await db
        .select()
        .from(suppressions)
        .where(eq(suppressions.email, email.toLowerCase()));
      if (!row)
        throw new HTTPException(404, {
          message: "That address isn't suppressed",
        });
      if (row.reason !== "manual")
        throw new HTTPException(400, {
          message:
            "Bounced and complaining addresses stay suppressed for good, to protect the sending domain.",
        });
      await db.delete(suppressions).where(eq(suppressions.email, row.email));
    },
  };
}
export type Sending = ReturnType<typeof createSending>;
