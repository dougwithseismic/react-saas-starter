/*
 * Free reads and "Free with your email" (PRD 94, part B). A browser gets a
 * reader id in a signed first-party cookie (`site_reader`), set by the
 * server only when a metered page or a paywall's email form needs one; its
 * free reads are counted against it, or against the account it's linked to
 * once someone signs in there. So signing out, or clearing the reader
 * cookie while signed in, never starts the month again: both lead back to
 * the account. Bots and crawlers get no reader and use no reads.
 *
 * "Free with your email" opens a lock for the browser session at once (a
 * signed session cookie, `site_reader_email`), and for good once the
 * address confirms: signed out, when the confirmation comes back after
 * this browser gave the address; signed in, when the account's address is
 * verified and a confirmed subscriber backs it (as courses do, PRD 99).
 * Addresses join the audience through its own double opt-in.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import {
  audienceLimits,
  defaultMeterSettings,
  type MeterSettings,
  meterMonth,
  meterPreloadParam,
  meterResets,
  type PageMeter,
  type PaywallEmail,
  type PaywallEmailInput,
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
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv, Session } from "../../lib/context.js";
import { requestSession } from "../../lib/request-session.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { isBot } from "../experiments/visitor.js";

const { paywallReaders, paywallReads, siteSettings, subscribers } = schema;

/** A reader cookie lasts a year; free reads are counted by the month. */
const readerMaxAge = 60 * 60 * 24 * 365;
/**
 * How long "Free with your email" opens a lock before the address is
 * confirmed: the browser session, and at most this, since a browser that
 * restores its session keeps session cookies.
 */
const emailSessionSeconds = 60 * 60 * 12;
/** New readers one address may start an hour (signed out only). */
const readerMints = { limit: 30, windowMs: 60 * 60_000 };
/** How long the meter's settings are kept before being read again. */
const settingsTtl = 10_000;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The parts of an account the meter and email grants read. */
export type Reader = Pick<Session["user"], "id" | "email" | "emailVerified">;

/** A page's target is its id; an answer's is `answer:<id>`. */
export const answerTarget = (id: string) => `answer:${id}`;

/**
 * Where new readers are counted from: an IPv4 address as it is, an IPv6
 * one by its /64, the block one home or phone is usually given, so
 * stepping through its addresses doesn't start more.
 */
export function mintSource(address: string) {
  if (isIP(address) !== 6 || address.includes(".")) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? front
      : [
          ...front,
          ...Array<string>(Math.max(0, 8 - front.length - back.length)).fill(
            "0",
          ),
          ...back,
        ];
  return `${groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group || "0", 16).toString(16))
    .join(":")}::/64`;
}

export function createReaders(
  db: Database,
  {
    auth,
    secret,
    secure,
    timeZone = async () => "UTC",
    subscribe,
    now = () => new Date(),
  }: {
    auth: Auth;
    secret: string;
    /** Sends the cookies over HTTPS only (production). */
    secure: boolean;
    /** The site's time zone, which months are counted in. */
    timeZone?: () => Promise<string>;
    /** The audience's double opt-in (PRD 35). */
    subscribe?: (input: {
      email: string;
      source: string;
      consent: string;
      page?: string;
      referrer?: string;
      utm?: PaywallEmailInput["utm"];
      nickname?: string;
      elapsedMs?: number;
    }) => Promise<{ result: "sent" | "already" }>;
    now?: () => Date;
  },
) {
  const mints = fixedWindow(readerMints);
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

  /**
   * A new reader for this browser, its cookie set on the answer. Signed
   * out, one address starts at most a few an hour: past that, no reader
   * (and so no free read), as for a browser that keeps no cookies.
   */
  async function mint(c: Context<AppEnv>, userId: string | null) {
    if (!userId) {
      const address = c.req.header(CLIENT_IP_HEADER) ?? "unknown";
      if (!mints.take(mintSource(address)).ok) return null;
    }
    const id = crypto.randomUUID();
    await db.insert(paywallReaders).values({ id, userId, createdAt: now() });
    setCookie(c, readerCookie, readerValue(id), {
      httpOnly: true,
      sameSite: "Lax",
      secure,
      path: "/",
      maxAge: readerMaxAge,
    });
    return { id, userId };
  }

  async function readerRow(id: string) {
    const [row] = await db
      .select({ id: paywallReaders.id, userId: paywallReaders.userId })
      .from(paywallReaders)
      .where(eq(paywallReaders.id, id));
    return row ?? null;
  }

  /**
   * Links this browser's reader to the account signed in on it: its free
   * reads so far move to the account, so signing out later (or clearing
   * one cookie) counts on from where they were.
   */
  async function link(readerId: string, userId: string) {
    await db.transaction(async (tx) => {
      await tx
        .update(paywallReaders)
        .set({ userId })
        .where(eq(paywallReaders.id, readerId));
      await tx.execute(sql`
        insert into ${paywallReads} (subject, month, target, read_at)
        select ${`u:${userId}`}, month, target, read_at from ${paywallReads}
        where subject = ${`r:${readerId}`}
        on conflict do nothing`);
      await tx
        .delete(paywallReads)
        .where(eq(paywallReads.subject, `r:${readerId}`));
    });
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
    const id = cookieReader(c);
    const row = id ? await readerRow(id) : null;
    if (user) {
      if (row && row.userId !== user.id) await link(row.id, user.id);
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

  /**
   * A free read of `target` this month: once read this month it's open
   * again for nothing; else it uses one while any are left (with `use`).
   * Serialised per reader, so two tabs can't both take the last one.
   */
  async function take(
    who: string,
    target: string,
    limit: number,
    month: string,
    { use }: { use: boolean },
  ) {
    return db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${who}))`);
      const [seen] = await tx
        .select({ target: paywallReads.target })
        .from(paywallReads)
        .where(
          and(
            eq(paywallReads.subject, who),
            eq(paywallReads.month, month),
            eq(paywallReads.target, target),
          ),
        );
      const [tally] = await tx
        .select({ n: count() })
        .from(paywallReads)
        .where(
          and(eq(paywallReads.subject, who), eq(paywallReads.month, month)),
        );
      const used = tally?.n ?? 0;
      if (seen) return { used, opened: true };
      if (!use || used >= limit) return { used, opened: false };
      await tx
        .insert(paywallReads)
        .values({ subject: who, month, target, readAt: now() })
        .onConflictDoNothing();
      return { used: used + 1, opened: true };
    });
  }

  return {
    settings,
    subject,

    /**
     * Where this visitor stands with free reads on a lock that allows
     * them and doesn't pass them: using one on `target` with `use` (the
     * page's own answer), or only looking (its test's variant). Null when
     * the meter doesn't apply: free reads are off, or it's a bot or
     * crawler, an admin, or a browser that can't be told apart.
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
      const session = await requestSession(c, auth);
      if (session?.user.role === "admin") return null;
      const who = await subject(c, session?.user ?? null, { mint: use });
      if (!who) return null;
      const at = now();
      const zone = await timeZone();
      const { used, opened } = await take(
        who,
        target,
        reads,
        meterMonth(at, zone),
        { use },
      );
      return {
        limit: reads,
        used: Math.min(used, reads),
        left: Math.max(0, reads - used),
        resets: meterResets(at, zone),
        opened,
      };
    },

    /**
     * Whether "Free with your email" opens for this visitor: they gave an
     * address in this browser session, or a confirmed subscriber backs
     * their verified address (signed in), or this browser's (signed out).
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
      const id = cookieReader(c);
      if (!id) return false;
      const [row] = await db
        .select({ id: paywallReaders.id })
        .from(paywallReaders)
        .innerJoin(subscribers, eq(subscribers.id, paywallReaders.subscriberId))
        .where(
          and(
            eq(paywallReaders.id, id),
            eq(subscribers.status, "confirmed"),
            isNotNull(paywallReaders.emailAt),
            gte(subscribers.confirmedAt, paywallReaders.emailAt),
          ),
        );
      return !!row;
    },

    /**
     * "Free with your email" from a paywall. The address joins the
     * audience (its double opt-in, consent line and bot checks), and the
     * lock opens for this browser session. Signed in, it's the account's
     * address, and nothing is sent until that's verified (`verify`).
     */
    async giveEmail(
      c: Context<AppEnv>,
      raw: PaywallEmailInput,
    ): Promise<PaywallEmail> {
      const input = paywallEmailInputSchema.parse(raw);
      if (!subscribe)
        throw new HTTPException(503, { message: "Email signups are off" });
      const session = await requestSession(c, auth);
      const user = session?.user ?? null;
      // A bot is answered as a person, and opens nothing.
      if (
        input.nickname?.trim() ||
        input.elapsedMs === undefined ||
        input.elapsedMs < audienceLimits.signupFillMs
      )
        return { state: "open", confirmed: false };
      // Anyone can sign up with someone else's address: an account's
      // grants wait until its own is verified (as courses' do).
      if (user && !user.emailVerified)
        return { state: "verify", confirmed: false };
      const email = user?.email.toLowerCase() ?? input.email;
      if (!email)
        throw new HTTPException(400, { message: "Enter your email address" });
      const result = await subscribe({
        email,
        source: paywallAudienceSource,
        consent: input.consent,
        page: input.path.split("?")[0],
        referrer: input.referrer,
        utm: input.utm,
        nickname: input.nickname,
        elapsedMs: input.elapsedMs,
      });
      const [row] = await db
        .select({ id: subscribers.id })
        .from(subscribers)
        .where(eq(subscribers.email, email));
      // The browser's reader remembers the address and when it was given,
      // so its confirmation opens the page here for good.
      const id = cookieReader(c);
      const reader =
        (id ? await readerRow(id) : null) ?? (await mint(c, user?.id ?? null));
      // Signed in: linked as signing in links it, its reads moved over.
      if (reader && user && reader.userId !== user.id)
        await link(reader.id, user.id);
      if (reader && row)
        await db
          .update(paywallReaders)
          .set({ subscriberId: row.id, emailAt: now() })
          .where(eq(paywallReaders.id, reader.id));
      const expires = Math.floor(now().getTime() / 1000) + emailSessionSeconds;
      setCookie(
        c,
        readerEmailCookie,
        `${expires}.${sign("paywall-email", String(expires))}`,
        { httpOnly: true, sameSite: "Lax", secure, path: "/" },
      );
      // Signed in with a verified address that's already confirmed: open
      // for good. Signed out, an address confirmed before isn't proof the
      // visitor owns it, so it opens for the session only.
      return {
        state: "open",
        confirmed: !!user && result.result === "already",
      };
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

    /** This month's free reads, and the addresses given on paywalls. */
    async stats() {
      const zone = await timeZone();
      const at = now();
      const month = meterMonth(at, zone);
      const [[reads], [emails]] = await Promise.all([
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
            joined:
              sql<number>`count(distinct ${paywallReaders.subscriberId})`.mapWith(
                Number,
              ),
            confirmed:
              sql<number>`count(distinct ${paywallReaders.subscriberId}) filter (where ${subscribers.status} = 'confirmed')`.mapWith(
                Number,
              ),
          })
          .from(paywallReaders)
          .leftJoin(
            subscribers,
            eq(subscribers.id, paywallReaders.subscriberId),
          )
          .where(isNotNull(paywallReaders.emailAt)),
      ]);
      return {
        timeZone: zone,
        month,
        resets: meterResets(at, zone),
        used: reads?.used ?? 0,
        readers: reads?.readers ?? 0,
        joined: emails?.joined ?? 0,
        confirmed: emails?.confirmed ?? 0,
      };
    },

    /**
     * Whether the request carries a reader's cookies (free reads, or an
     * address given): a locked page's or answer's reply is theirs alone.
     * Reads cookies only, so it's free.
     */
    holds(c: Context<AppEnv>) {
      const cookies = getCookie(c);
      return readerCookie in cookies || readerEmailCookie in cookies;
    },

    /** What a browser's personal renders are counted by. */
    renderKey(c: Context<AppEnv>) {
      const id = cookieReader(c);
      return id
        ? `reader:${id}`
        : `ip:${c.req.header(CLIENT_IP_HEADER) ?? "unknown"}`;
    },

    /**
     * Before a metered page's personal render: the cookie header its own
     * requests send, with a reader for a browser without one (its cookie
     * set on the answer too). Null for a bot or crawler, with free reads
     * off, or past the address's limit of new readers.
     */
    async renderCookie(c: Context<AppEnv>) {
      const cookie = c.req.header("cookie") ?? "";
      if (isBot(c.req.header("user-agent"))) return null;
      if ((await settings()).reads <= 0) return null;
      if (cookieReader(c)) return cookie;
      const session = await requestSession(c, auth);
      const made = await mint(c, session?.user.id ?? null);
      if (!made) return null;
      const value = `${readerCookie}=${readerValue(made.id)}`;
      return cookie ? `${cookie}; ${value}` : value;
    },
  };
}
export type Readers = ReturnType<typeof createReaders>;

/**
 * Deletes what free reads no longer need, once a day: reads from before
 * last month (a month's count only ever looks at its own), and readers no
 * account or address is linked to whose cookie has expired (a year after
 * it was set; it's never set again). A deleted account's reads go with
 * its month, and its readers a year on.
 */
export async function prunePaywallReaders(
  db: Database,
  now: Date = new Date(),
) {
  const kept = meterMonth(new Date(now.getTime() - 62 * 86_400_000), "UTC");
  await db.delete(paywallReads).where(lt(paywallReads.month, kept));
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
