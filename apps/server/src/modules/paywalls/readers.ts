/*
 * Free reads and "Free with your email" (PRD 94, part B). A browser gets a
 * reader id in a signed first-party cookie (`site_reader`), set by the
 * server only when a metered page or a paywall's email form needs one; its
 * free reads are counted against it, or against the account it's linked to
 * once someone signs in there. So signing out, or clearing the reader
 * cookie while signed in, never starts the month again: both lead back to
 * the account. Bots and crawlers get no reader and use no reads.
 *
 * The meter is soft, as every metered paywall's is: a visitor who isn't
 * signed in and clears their cookies gets a new reader, with new free
 * reads. What stops that going far is the network: new readers from one
 * address block (an IPv4 address, or an IPv6 /64) are limited an hour, and
 * readers less than a day old share a day's free reads per block. Readers
 * with history (a day old or more, or reads in an earlier month) never
 * count against it, so a shared network doesn't lock out its regulars.
 *
 * "Free with your email" opens a lock for the browser session at once (a
 * signed session cookie, `site_reader_email`), and for good once the
 * address confirms: signed out, for the browser the emailed link names
 * (the confirmation's, or for an address confirmed before, a link that
 * opens it); signed in, when the account's address is verified and a
 * confirmed subscriber backs it (as courses do, PRD 99). Addresses join
 * the audience through its own double opt-in. A confirmation names only
 * the browser that started the signup: someone else typing a pending
 * address never gets what its owner's click opens.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  audienceLimits,
  defaultMeterSettings,
  isReadOnly,
  type MeterSettings,
  meterMonth,
  meterPreloadParam,
  meterResets,
  overlaySettingsOf,
  type PageMeter,
  type PaywallEmail,
  type PaywallEmailInput,
  type PaywallEmailLink,
  paywallAudienceSource,
  paywallEmailInputSchema,
  readerCookie,
  readerEmailCookie,
  readMeterSettings,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  lt,
  schema,
  sql,
} from "@repo/db";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { addressBlock, CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv, Session } from "../../lib/context.js";
import { requestSession } from "../../lib/request-session.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Audience } from "../audience/service.js";
import type { Auth } from "../auth/auth.js";
import { isBot } from "../experiments/visitor.js";
import { overlayPages } from "../overlays/site.js";

const {
  pages,
  paywallLinkSends,
  paywallReaders,
  paywallReads,
  paywallSourceReads,
  siteSettings,
  subscribers,
} = schema;

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Executor = Database | Transaction;

const dayMs = 86_400_000;
/** A reader cookie lasts a year; free reads are counted by the month. */
const readerMaxAge = 60 * 60 * 24 * 365;
/**
 * How long "Free with your email" opens a lock before the address is
 * confirmed: the browser session, and at most this, since a browser that
 * restores its session keeps session cookies.
 */
const emailSessionSeconds = 60 * 60 * 12;
/**
 * New readers one network (an address block) may start an hour, signed
 * out. High enough for an office or a campus behind one address: it only
 * slows a script dropping its cookie.
 */
const readerMints = { limit: 60, windowMs: 60 * 60_000 };
/**
 * Free reads that readers less than a day old may take a day from one
 * network, as times the month's meter. Readers with history aren't
 * counted, so this is a cap on cookie churn, not on a busy network.
 */
const freshReadsPerMeter = 20;
/** How long a new reader counts against its network's share. */
const freshReaderMs = 24 * 60 * 60_000;
/** Browsers one confirmed address keeps open for good: the oldest go. */
const openBrowsers = 5;
/** Browsers one address may open for good a day. */
const opensPerDay = 5;
/**
 * Links that open a browser, emailed to one confirmed address a day, and
 * the time between two, whichever browsers ask.
 */
const linksPerDay = 3;
const linkSpacingMs = audienceLimits.resendMinutes * 60_000;
/** How long a link that opens a browser works. */
const openLinkSeconds = 14 * 24 * 60 * 60;
/** A reader nothing holds on to (no reads, account or address), kept. */
const idleReaderMs = 62 * dayMs;
/** How long the meter's settings are kept before being read again. */
const settingsTtl = 10_000;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The parts of an account the meter and email grants read. */
export type Reader = Pick<Session["user"], "id" | "email" | "emailVerified">;

/**
 * A browser's reader as the meter and email grants need it. `open`: a
 * link emailed for it was opened and its address is still confirmed.
 */
type ReaderRow = {
  id: string;
  userId: string | null;
  subscriberId: string | null;
  /** When it was given its address (see giveEmail). */
  emailAt: Date | null;
  /** When a link naming it for that address was emailed. */
  linkSentAt: Date | null;
  createdAt: Date;
  open: boolean;
};

/** A page's target is its id; an answer's is `answer:<id>`. */
export const answerTarget = (id: string) => `answer:${id}`;

/** The UTC day a source's reads are counted in: "2026-12-02". */
const utcDay = (at: Date) => at.toISOString().slice(0, 10);

export function createReaders(
  db: Database,
  {
    auth,
    secret,
    secure,
    timeZone = async () => "UTC",
    audience,
    title = async () => null,
    now = () => new Date(),
  }: {
    auth: Auth;
    secret: string;
    /** Sends the cookies over HTTPS only (production). */
    secure: boolean;
    /** The site's time zone, which months are counted in. */
    timeZone?: () => Promise<string>;
    /** The audience's double opt-in (PRD 35), and its links. */
    audience?: Pick<Audience, "subscribe" | "openLink">;
    /** A page's title, from its address, for the link that opens it. */
    title?: (path: string) => Promise<string | null>;
    now?: () => Date;
  },
) {
  const mints = fixedWindow(readerMints);
  // A request's reader, read once however many locks ask.
  const readers = new WeakMap<Context<AppEnv>, Promise<ReaderRow | null>>();
  let cached: { at: number; read: Promise<MeterSettings> } | null = null;

  const sign = (purpose: string, value: string) =>
    createHmac("sha256", secret)
      .update(`${purpose}:${value}`)
      .digest("base64url");
  const sameSignature = (expected: string, given: string) => {
    const a = Buffer.from(expected);
    const b = Buffer.from(given);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const readerValue = (id: string) => `${id}.${sign("paywall-reader", id)}`;

  /**
   * The network a request comes from, for new readers' limits: its address
   * block (an IPv4 address, or an IPv6 /64), which a client can't change
   * as it can its user agent. Only a hash of it is kept.
   */
  const sourceOf = (c: Context<AppEnv>) =>
    sign(
      "paywall-source",
      addressBlock(c.req.header(CLIENT_IP_HEADER) ?? "unknown"),
    );

  /** The reader id the request's cookie holds, when we signed it. */
  function cookieReader(c: Context<AppEnv>) {
    const [id, signature] = getCookie(c, readerCookie)?.split(".") ?? [];
    if (!id || !signature || !uuidPattern.test(id)) return null;
    return sameSignature(sign("paywall-reader", id), signature) ? id : null;
  }

  /** Whether the request holds a current "Free with your email" cookie. */
  function emailSession(c: Context<AppEnv>) {
    const [exp, signature] = getCookie(c, readerEmailCookie)?.split(".") ?? [];
    const expires = Number(exp);
    if (!signature || !Number.isInteger(expires)) return false;
    if (expires * 1000 < now().getTime()) return false;
    return sameSignature(sign("paywall-email", String(expires)), signature);
  }

  async function readerRow(id: string): Promise<ReaderRow | null> {
    const [row] = await db
      .select({
        id: paywallReaders.id,
        userId: paywallReaders.userId,
        subscriberId: paywallReaders.subscriberId,
        emailAt: paywallReaders.emailAt,
        linkSentAt: paywallReaders.linkSentAt,
        createdAt: paywallReaders.createdAt,
        open: sql<boolean>`coalesce(${paywallReaders.boundAt} is not null and ${subscribers.status} = 'confirmed', false)`,
      })
      .from(paywallReaders)
      .leftJoin(subscribers, eq(subscribers.id, paywallReaders.subscriberId))
      .where(eq(paywallReaders.id, id));
    return row ?? null;
  }

  /**
   * This browser's reader, from its cookie: read once a request. Null for
   * a cookie naming a reader since pruned, which counts as no cookie: a
   * new reader is made through the same limits.
   */
  function current(c: Context<AppEnv>) {
    let found = readers.get(c);
    if (!found) {
      const id = cookieReader(c);
      found = id ? readerRow(id) : Promise.resolve(null);
      readers.set(c, found);
    }
    return found;
  }
  const remember = (c: Context<AppEnv>, row: ReaderRow) => {
    readers.set(c, Promise.resolve(row));
    return row;
  };

  /**
   * The account signed in, as free reads see it. A read-only one, the
   * shared demo login above all (PRD 106), is the signed-out visitor it is
   * on the public site: its reads count on the browser's own reader, and
   * no browser is linked to it, so one visitor's reads never use up
   * another's and signing out leaves nothing behind.
   */
  async function account(c: Context<AppEnv>) {
    const session = await requestSession(c, auth);
    return session && !isReadOnly(session.user.role) ? session.user : null;
  }

  /**
   * A new reader for this browser, its cookie set on the answer. Signed
   * out, one network starts so many an hour: past that, no reader (and so
   * no free read), as for a browser that keeps no cookies.
   */
  async function mint(c: Context<AppEnv>, userId: string | null) {
    if (!userId && !mints.take(sourceOf(c)).ok) return null;
    const id = crypto.randomUUID();
    const createdAt = now();
    await db.insert(paywallReaders).values({ id, userId, createdAt });
    setCookie(c, readerCookie, readerValue(id), {
      httpOnly: true,
      sameSite: "Lax",
      secure,
      path: "/",
      maxAge: readerMaxAge,
    });
    return remember(c, {
      id,
      userId,
      subscriberId: null,
      emailAt: null,
      linkSentAt: null,
      createdAt,
      open: false,
    });
  }

  /**
   * Links this browser's reader to the account signed in on it: its free
   * reads so far move to the account, so signing out later (or clearing
   * one cookie) counts on from where they were.
   */
  async function link(c: Context<AppEnv>, reader: ReaderRow, userId: string) {
    await db.transaction(async (tx) => {
      await tx
        .update(paywallReaders)
        .set({ userId })
        .where(eq(paywallReaders.id, reader.id));
      await tx.execute(sql`
        insert into ${paywallReads} (subject, month, target, read_at)
        select ${`u:${userId}`}, month, target, read_at from ${paywallReads}
        where subject = ${`r:${reader.id}`}
        on conflict do nothing`);
      await tx
        .delete(paywallReads)
        .where(eq(paywallReads.subject, `r:${reader.id}`));
    });
    return remember(c, { ...reader, userId });
  }

  /**
   * Who the free reads count against: the account signed in, else the
   * account this browser's reader is linked to, else the reader. With
   * `mint`, a browser without a reader gets one. Null when there's none.
   */
  async function subject(
    c: Context<AppEnv>,
    user: Pick<Reader, "id"> | null,
    { mint: create = false }: { mint?: boolean } = {},
  ) {
    const row = await current(c);
    if (user) {
      if (row && row.userId !== user.id) await link(c, row, user.id);
      else if (!row && create) await mint(c, user.id);
      return `u:${user.id}`;
    }
    if (row) return row.userId ? `u:${row.userId}` : `r:${row.id}`;
    if (!create) return null;
    const made = await mint(c, null);
    return made ? `r:${made.id}` : null;
  }

  /** The meter's settings, read at most every ten seconds. */
  function settings({ fresh = false } = {}) {
    if (!fresh && cached && Date.now() - cached.at < settingsTtl)
      return cached.read;
    const entry = {
      at: Date.now(),
      read: db
        .select({ meter: siteSettings.paywallMeter })
        .from(siteSettings)
        .limit(1)
        .then(([row]) =>
          row ? readMeterSettings(row.meter) : defaultMeterSettings,
        ),
    };
    cached = entry;
    entry.read.catch(() => {
      if (cached === entry) cached = null;
    });
    return entry.read;
  }

  /** The month's reads so far for one reader, and whether `target` is one. */
  async function tally(
    from: Executor,
    who: string,
    month: string,
    target: string,
  ) {
    const [row] = await from
      .select({
        used: sql<number>`count(*)::int`,
        seen: sql<boolean>`coalesce(bool_or(${paywallReads.target} = ${target}), false)`,
      })
      .from(paywallReads)
      .where(and(eq(paywallReads.subject, who), eq(paywallReads.month, month)));
    return { used: row?.used ?? 0, seen: row?.seen === true };
  }

  /**
   * Counts a new reader's read against its network's day, unless the
   * network's new readers have had their share: so many times the month's
   * meter. A reader with reads in an earlier month isn't new, however its
   * row came to be young, and isn't counted.
   */
  async function fromNetwork(
    tx: Transaction,
    who: string,
    month: string,
    source: string,
    limit: number,
  ) {
    const [earlier] = await tx
      .select({ month: paywallReads.month })
      .from(paywallReads)
      .where(and(eq(paywallReads.subject, who), lt(paywallReads.month, month)))
      .limit(1);
    if (earlier) return true;
    const rows = await tx.execute<{ reads: number }>(sql`
      insert into ${paywallSourceReads} (source, day, reads)
      values (${source}, ${utcDay(now())}, 1)
      on conflict (source, day) do update
        set reads = ${paywallSourceReads.reads} + 1
        where ${paywallSourceReads.reads} < ${limit * freshReadsPerMeter}
      returning reads`);
    return rows.rows.length > 0;
  }

  /**
   * A free read of `target` this month: once read this month it's open
   * again for nothing; else it uses one while any are left (with `use`),
   * and, for a reader less than a day old (`source`, its network), while
   * the network's new readers have reads left today (else `capped`).
   * Serialised per reader, so two tabs can't both take the last one; a
   * page read already, or only looked at, takes one query and no lock.
   */
  async function take(
    who: string,
    target: string,
    limit: number,
    month: string,
    { use, source }: { use: boolean; source: string | null },
  ): Promise<{ used: number; opened: boolean; capped?: true }> {
    const first = await tally(db, who, month, target);
    if (first.seen) return { used: first.used, opened: true };
    if (!use || first.used >= limit) return { used: first.used, opened: false };
    return db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${who}))`);
      const { used, seen } = await tally(tx, who, month, target);
      if (seen) return { used, opened: true };
      if (used >= limit) return { used, opened: false };
      if (source && !(await fromNetwork(tx, who, month, source, limit)))
        return { used, opened: false, capped: true };
      await tx
        .insert(paywallReads)
        .values({ subject: who, month, target, readAt: now() })
        .onConflictDoNothing();
      return { used: used + 1, opened: true };
    });
  }

  /**
   * A token naming this reader for one address, for the link that opens
   * it for good: `<reader>.<expires>.<signature>`.
   */
  function openToken(readerId: string, subscriberId: string) {
    const expires = Math.floor(now().getTime() / 1000) + openLinkSeconds;
    return `${readerId}.${expires}.${sign(
      "paywall-open",
      `${readerId}.${subscriberId}.${expires}`,
    )}`;
  }

  /**
   * The browser a pending address's confirmation named: the reader still
   * holding the address that a confirmation last went out for. Null when
   * none did, or that browser has since been given another address.
   */
  async function namedFor(subscriberId: string) {
    const [named] = await db
      .select({ id: paywallReaders.id })
      .from(paywallReaders)
      .where(
        and(
          eq(paywallReaders.subscriberId, subscriberId),
          isNotNull(paywallReaders.linkSentAt),
        ),
      )
      .orderBy(desc(paywallReaders.linkSentAt))
      .limit(1);
    return named?.id ?? null;
  }

  /**
   * Claims one of the day's links to a confirmed address: false past the
   * day's few, or within minutes of the last, whichever browser asks.
   * Counted by address, so a browser switching between addresses can't
   * send any of them more.
   */
  async function claimLink(subscriberId: string) {
    const at = now();
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`link:${subscriberId}`}))`,
      );
      const [recent] = await tx
        .select({ day: paywallLinkSends.day })
        .from(paywallLinkSends)
        .where(
          and(
            eq(paywallLinkSends.subscriberId, subscriberId),
            gte(
              paywallLinkSends.lastSentAt,
              new Date(at.getTime() - linkSpacingMs),
            ),
          ),
        )
        .limit(1);
      if (recent) return false;
      const rows = await tx.execute<{ sends: number }>(sql`
        insert into ${paywallLinkSends} (subscriber_id, day, sends, last_sent_at)
        values (${subscriberId}, ${utcDay(at)}, 1, ${at})
        on conflict (subscriber_id, day) do update
          set sends = ${paywallLinkSends.sends} + 1, last_sent_at = excluded.last_sent_at
          where ${paywallLinkSends.sends} < ${linksPerDay}
        returning sends`);
      return rows.rows.length > 0;
    });
  }

  /**
   * Whether a paywall id is one of the site's published paywalls: what a
   * form says it was given on is stored only then (else the plain
   * message, which a lock whose paywall is a draft or gone shows).
   */
  async function publishedPaywall(id: string) {
    const [row] = await db
      .select({ published: pages.published })
      .from(pages)
      .where(and(eq(pages.id, id), overlayPages, isNotNull(pages.publishedAt)));
    return overlaySettingsOf(row?.published?.content)?.kind === "paywall";
  }

  return {
    settings,
    subject,

    /**
     * Where this visitor stands with free reads on a lock that allows
     * them and doesn't pass them: using one on `target` with `use` (the
     * page's own answer), or only looking (its test's variant). `capped`
     * when a new reader's network has had its share today. Null when the
     * meter doesn't apply: free reads are off, or it's a bot or crawler,
     * an admin, or a browser that can't be told apart.
     */
    async meter(
      c: Context<AppEnv>,
      target: string,
      { use }: { use: boolean },
    ): Promise<PageMeter | null> {
      // A link's preload looks without using a read: the visit asks.
      if (c.req.query(meterPreloadParam) === "1") return null;
      if (isBot(c.req.header("user-agent"))) return null;
      const { reads } = await settings();
      if (reads <= 0) return null;
      const user = await account(c);
      if (user?.role === "admin") return null;
      const who = await subject(c, user, { mint: use });
      if (!who) return null;
      const at = now();
      const zone = await timeZone();
      // Only a reader less than a day old counts against its network.
      const row = who.startsWith("r:") ? await current(c) : null;
      const fresh =
        !!row && at.getTime() - row.createdAt.getTime() < freshReaderMs;
      const taken = await take(who, target, reads, meterMonth(at, zone), {
        use,
        source: fresh ? sourceOf(c) : null,
      });
      return {
        limit: reads,
        used: Math.min(taken.used, reads),
        left: Math.max(0, reads - taken.used),
        resets: meterResets(at, zone),
        opened: taken.opened,
        ...(taken.capped ? { capped: true as const } : {}),
      };
    },

    /**
     * Whether "Free with your email" opens for this visitor: they gave an
     * address in this browser session, or a confirmed subscriber backs
     * their verified address (signed in), or this browser was opened by a
     * link emailed to an address still confirmed (signed out).
     */
    async subscriber(c: Context<AppEnv>, user: Reader | null) {
      if (emailSession(c)) return true;
      if (user) {
        if (!user.emailVerified) return false;
        const [row] = await db
          .select({ id: subscribers.id })
          .from(subscribers)
          .where(
            and(
              eq(subscribers.email, user.email.toLowerCase()),
              eq(subscribers.status, "confirmed"),
            ),
          );
        return !!row;
      }
      return (await current(c))?.open === true;
    },

    /**
     * "Free with your email" from a paywall. The address joins the
     * audience (its double opt-in, consent line and bot checks), and the
     * lock opens for this browser session. Signed out, the link emailed
     * opens it for good: the confirmation, when this browser started the
     * signup, or for an address confirmed before, a link that opens this
     * browser (a few a day per address). `link` says which went, so the
     * page promises only what was sent. Signed in, it's the account's
     * address, and nothing is sent until that's verified (`verify`).
     */
    async giveEmail(
      c: Context<AppEnv>,
      raw: PaywallEmailInput,
    ): Promise<PaywallEmail> {
      const input = paywallEmailInputSchema.parse(raw);
      if (!audience)
        throw new HTTPException(503, { message: "Email signups are off" });
      // The read-only demo gives an address as a signed-out visitor: the
      // read-only middleware drops its session here already.
      const user = await account(c);
      // A bot is answered as a person, and opens nothing.
      if (
        input.nickname?.trim() ||
        input.elapsedMs === undefined ||
        input.elapsedMs < audienceLimits.signupFillMs
      )
        return {
          state: "open",
          confirmed: false,
          result: "sent",
          joined: false,
          link: "sent",
        };
      // Anyone can sign up with someone else's address: an account's
      // grants wait until its own is verified (as courses' do).
      if (user && !user.emailVerified)
        return {
          state: "verify",
          confirmed: false,
          result: "sent",
          joined: false,
          link: "none",
        };
      const email = user?.email.toLowerCase() ?? input.email;
      if (!email)
        throw new HTTPException(400, { message: "Enter your email address" });
      const page = input.path.split("?")[0] || "/";
      // The browser's reader remembers the address; signed in, it's
      // linked as signing in links it, its reads moved over.
      let reader = (await current(c)) ?? (await mint(c, user?.id ?? null));
      if (reader && user && reader.userId !== user.id)
        reader = await link(c, reader, user.id);
      const signedOut = reader && !user ? reader : null;
      const at = now();
      const recently = (sent: Date | null) =>
        !!sent && at.getTime() - sent.getTime() < dayMs;
      // Whether the confirmation that went names this browser.
      let mine = false;
      const { result, joined, emailed } = await audience.subscribe(
        {
          email,
          source: paywallAudienceSource,
          consent: input.consent,
          page,
          referrer: input.referrer,
          utm: input.utm,
          nickname: input.nickname,
          elapsedMs: input.elapsedMs,
        },
        {
          next: page,
          // Signed out, the confirmation opens this browser for good when
          // it started this signup. A resend names the browser the first
          // confirmation named, whichever browser asked for it, so someone
          // else typing a pending address never gets what its owner's
          // click opens. Signed in, the account's verified address opens it.
          open: signedOut
            ? async (subscriberId, { resend }) => {
                const named = resend
                  ? await namedFor(subscriberId)
                  : signedOut.id;
                mine = (named ?? signedOut.id) === signedOut.id;
                return openToken(named ?? signedOut.id, subscriberId);
              }
            : undefined,
        },
      );
      const opens = emailed && mine;
      const [row] = await db
        .select({ id: subscribers.id })
        .from(subscribers)
        .where(eq(subscribers.email, email));
      // What the form was on: a published paywall, else the plain message.
      const paywall =
        input.paywall && (await publishedPaywall(input.paywall))
          ? input.paywall
          : null;
      let sent: PaywallEmailLink = "none";
      if (reader && row) {
        const same = reader.subscriberId === row.id;
        // Given the same address again within the day, the browser keeps
        // the time it was first given it: "confirmed since" stays true.
        const emailAt = same && recently(reader.emailAt) ? reader.emailAt : at;
        const linkSentAt = opens ? at : same ? reader.linkSentAt : null;
        if (signedOut && result === "sent")
          sent = opens
            ? "sent"
            : same && recently(reader.linkSentAt)
              ? "sent-earlier"
              : "none";
        await db
          .update(paywallReaders)
          .set({
            subscriberId: row.id,
            emailAt,
            emailPaywall: paywall,
            linkSentAt,
            // Another address than before: what opened it was that one's.
            ...(same ? {} : { boundAt: null }),
          })
          .where(eq(paywallReaders.id, reader.id));
        reader = remember(c, {
          ...reader,
          subscriberId: row.id,
          emailAt,
          linkSentAt,
          open: same && reader.open,
        });
      }
      // Signed out, an address confirmed before isn't proof the visitor
      // owns it: a link that opens this browser for good goes to it. Once
      // a day for a browser, and a few a day for the address, spaced out,
      // however many browsers ask: past that, it's answered as sent and
      // nothing goes, so the answer doesn't say the address is busy.
      if (result === "already" && signedOut && reader && row) {
        if (reader.open) sent = "open";
        else if (recently(reader.linkSentAt)) sent = "sent-earlier";
        else if (!(await claimLink(row.id))) sent = "sent";
        else if (
          await audience.openLink({
            subscriberId: row.id,
            open: openToken(reader.id, row.id),
            next: page,
            title: (await title(page)) ?? "Keep reading",
          })
        ) {
          sent = "sent";
          await db
            .update(paywallReaders)
            .set({ linkSentAt: at })
            .where(eq(paywallReaders.id, reader.id));
          remember(c, { ...reader, linkSentAt: at });
        }
      }
      const expires = Math.floor(at.getTime() / 1000) + emailSessionSeconds;
      setCookie(
        c,
        readerEmailCookie,
        `${expires}.${sign("paywall-email", String(expires))}`,
        { httpOnly: true, sameSite: "Lax", secure, path: "/" },
      );
      return {
        state: "open",
        // Signed in with a verified address that's already confirmed.
        confirmed: !!user && result === "already",
        result,
        // A new signup: not an address given again before it's confirmed.
        joined,
        link: sent,
      };
    },

    /**
     * Opens the browser a "Free with your email" link names for good, once
     * its address is confirmed (the audience's confirm, with `open`). Not
     * when the link is old or altered, or the browser has been given
     * another address since; at most a few a day for one address, and the
     * oldest past the few it keeps open close.
     */
    async openFor(token: string, subscriber: { id: string }) {
      const [id, exp, signature] = token.split(".");
      const expires = Number(exp);
      if (!id || !signature || !uuidPattern.test(id)) return false;
      if (!Number.isInteger(expires) || expires * 1000 < now().getTime())
        return false;
      const expected = sign("paywall-open", `${id}.${subscriber.id}.${exp}`);
      if (!sameSignature(expected, signature)) return false;
      return db.transaction(async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`open:${subscriber.id}`}))`,
        );
        const [reader] = await tx
          .select({
            subscriberId: paywallReaders.subscriberId,
            boundAt: paywallReaders.boundAt,
          })
          .from(paywallReaders)
          .where(eq(paywallReaders.id, id));
        if (reader?.subscriberId !== subscriber.id) return false;
        if (reader.boundAt) return true;
        const at = now();
        const [today] = await tx
          .select({ n: count() })
          .from(paywallReaders)
          .where(
            and(
              eq(paywallReaders.subscriberId, subscriber.id),
              gte(paywallReaders.boundAt, new Date(at.getTime() - dayMs)),
            ),
          );
        if ((today?.n ?? 0) >= opensPerDay) return false;
        await tx
          .update(paywallReaders)
          .set({ boundAt: at })
          .where(eq(paywallReaders.id, id));
        await tx.execute(sql`
          update ${paywallReaders} set bound_at = null
          where id in (
            select id from ${paywallReaders}
            where subscriber_id = ${subscriber.id} and bound_at is not null
            order by bound_at desc
            offset ${openBrowsers}
          )`);
        return true;
      });
    },

    /** Saves the meter's settings; returns what they were, for the audit. */
    async setSettings(next: MeterSettings) {
      const before = await settings({ fresh: true });
      const [row] = await db
        .select({ id: siteSettings.id })
        .from(siteSettings)
        .limit(1);
      if (row)
        await db
          .update(siteSettings)
          .set({ paywallMeter: next })
          .where(eq(siteSettings.id, row.id));
      else
        await db
          .insert(siteSettings)
          .values({ id: "site", paywallMeter: next });
      cached = null;
      return { before, after: next };
    },

    /**
     * This month's free reads; and the addresses given on paywalls in the
     * last 30 days, those of them confirmed since, and how many each
     * paywall had ("default" for the plain message).
     */
    async stats() {
      const zone = await timeZone();
      const at = now();
      const month = meterMonth(at, zone);
      const since = gte(
        paywallReaders.emailAt,
        new Date(at.getTime() - 30 * dayMs),
      );
      const addresses = sql<number>`count(distinct ${paywallReaders.subscriberId})`;
      const [[reads], [emails], byPaywall] = await Promise.all([
        db
          .select({
            used: count(),
            readers:
              sql<number>`count(distinct ${paywallReads.subject})`.mapWith(
                Number,
              ),
          })
          .from(paywallReads)
          .where(eq(paywallReads.month, month)),
        db
          .select({
            joined: addresses.mapWith(Number),
            confirmed:
              sql<number>`count(distinct ${paywallReaders.subscriberId}) filter (where ${subscribers.status} = 'confirmed' and ${subscribers.confirmedAt} >= ${paywallReaders.emailAt})`.mapWith(
                Number,
              ),
          })
          .from(paywallReaders)
          .leftJoin(
            subscribers,
            eq(subscribers.id, paywallReaders.subscriberId),
          )
          .where(since),
        db
          .select({
            paywall: paywallReaders.emailPaywall,
            joined: addresses.mapWith(Number),
          })
          .from(paywallReaders)
          .where(since)
          .groupBy(paywallReaders.emailPaywall),
      ]);
      return {
        timeZone: zone,
        month,
        resets: meterResets(at, zone),
        used: reads?.used ?? 0,
        readers: reads?.readers ?? 0,
        joined: emails?.joined ?? 0,
        confirmed: emails?.confirmed ?? 0,
        joinedBy: new Map(
          byPaywall
            .filter((row) => row.joined > 0)
            .map((row) => [row.paywall ?? "default", row.joined]),
        ),
      };
    },

    /**
     * Whether the request carries a reader's cookies we signed (free
     * reads, or an address given): a locked page's or answer's reply is
     * theirs alone. Checks their signatures only, so it's cheap.
     */
    holds(c: Context<AppEnv>) {
      return cookieReader(c) !== null || emailSession(c);
    },

    /**
     * What a browser's personal renders are counted by: its reader, else
     * its network (an IPv6 /64 is one).
     */
    renderKey(c: Context<AppEnv>) {
      const id = cookieReader(c);
      return id
        ? `reader:${id}`
        : `ip:${addressBlock(c.req.header(CLIENT_IP_HEADER) ?? "unknown")}`;
    },

    /**
     * Before a metered page's personal render: the cookie header its own
     * requests send, with a reader for a browser without one, or whose
     * cookie names a reader since pruned (the new cookie set on this
     * answer, the one the browser gets). Null for a bot or crawler, with
     * free reads off, or past the network's limit of new readers.
     */
    async renderCookie(c: Context<AppEnv>) {
      const cookie = c.req.header("cookie") ?? "";
      if (isBot(c.req.header("user-agent"))) return null;
      if ((await settings()).reads <= 0) return null;
      if (await current(c)) return cookie;
      const made = await mint(c, (await account(c))?.id ?? null);
      if (!made) return null;
      const kept = cookie
        .split(";")
        .map((part) => part.trim())
        .filter((part) => part && !part.startsWith(`${readerCookie}=`));
      return [...kept, `${readerCookie}=${readerValue(made.id)}`].join("; ");
    },
  };
}
export type Readers = ReturnType<typeof createReaders>;

/**
 * Deletes what free reads no longer need, once a day: reads from before
 * last month (a month's count only ever looks at its own), networks' and
 * addresses' days before yesterday, readers nothing holds on to after two
 * months (no reads, account, address or link: a browser that comes back
 * counts as new, through the same limits), and readers no account or
 * address is linked to whose cookie has expired (a year after it was set;
 * it's never set again). An account's readers go with it.
 */
export async function prunePaywallReaders(
  db: Database,
  now: Date = new Date(),
) {
  const kept = meterMonth(new Date(now.getTime() - 62 * dayMs), "UTC");
  await db.delete(paywallReads).where(lt(paywallReads.month, kept));
  const yesterday = utcDay(new Date(now.getTime() - dayMs));
  await db
    .delete(paywallSourceReads)
    .where(lt(paywallSourceReads.day, yesterday));
  await db.delete(paywallLinkSends).where(lt(paywallLinkSends.day, yesterday));
  await db
    .delete(paywallReaders)
    .where(
      and(
        isNull(paywallReaders.userId),
        isNull(paywallReaders.subscriberId),
        isNull(paywallReaders.emailAt),
        lt(paywallReaders.createdAt, new Date(now.getTime() - idleReaderMs)),
        sql`not exists (select 1 from ${paywallReads} where ${paywallReads.subject} = 'r:' || ${paywallReaders.id})`,
      ),
    );
  await db
    .delete(paywallReaders)
    .where(
      and(
        isNull(paywallReaders.userId),
        isNull(paywallReaders.subscriberId),
        lt(
          paywallReaders.createdAt,
          new Date(now.getTime() - readerMaxAge * 1000),
        ),
      ),
    );
}

/**
 * Forgets a deleted account's free reads (Better Auth's `user.delete.before`
 * hook, so a failure stops the deletion and it can be tried again; its
 * readers go with the account's row). Idempotent.
 */
export async function forgetPaywallAccount(db: Database, userId: string) {
  await db.delete(paywallReads).where(eq(paywallReads.subject, `u:${userId}`));
}

/**
 * Unlinks every browser from a read-only account and forgets the reads
 * counted against it: the shared demo login, at each sign-in to it (PRD
 * 106), for browsers linked before its reads counted as a signed-out
 * visitor's. Idempotent.
 */
export async function unlinkPaywallAccount(db: Database, userId: string) {
  await db
    .update(paywallReaders)
    .set({ userId: null })
    .where(eq(paywallReaders.userId, userId));
  await forgetPaywallAccount(db, userId);
}
