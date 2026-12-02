import assert from "node:assert/strict";
import test from "node:test";
import { audienceLimits } from "@repo/contracts";
import { createDatabase, eq, ilike, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createEmailSender } from "../../src/modules/auth/email.js";
import { testIp } from "./client-ip.js";

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

type Sent = {
  transactionalId: string;
  email: string;
  dataVariables: Record<string, string>;
};

test("the audience signs up with double opt-in, unsubscribes in one click, sends enquiries and gets downloads", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    LOOPS_API_KEY: "loops-test-key",
    LOOPS_CONFIRM_SUBSCRIPTION_TEMPLATE_ID: "tpl-confirm",
    LOOPS_DOWNLOAD_TEMPLATE_ID: "tpl-download",
    LOOPS_ENQUIRY_TEMPLATE_ID: "tpl-enquiry",
    CONTACT_EMAIL: "owner@example.com",
    LOOPS_AUDIENCE_SYNC: "true",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  // Nothing leaves the process: Loops is a fake that records each call.
  const sent: Sent[] = [];
  const synced: { email: string; subscribed: boolean; source?: string }[] = [];
  const forgotten: string[] = [];
  const events: {
    email: string;
    eventName: string;
    eventProperties: Record<string, string>;
  }[] = [];
  const loops = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    if (String(url).endsWith("/transactional")) sent.push(body);
    else if (String(url).endsWith("/contacts/delete"))
      forgotten.push(body.email);
    else if (String(url).endsWith("/events/send")) events.push(body);
    else synced.push(body);
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  }) as typeof fetch;
  const auth = createAuth(db, env);
  const audience = createAudience(db, env, {
    logger: { warn() {}, info() {} } as never,
    sendEmail: createEmailSender(env, loops),
    transport: loops,
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    audience,
  );
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const address = (name: string) => `${name}-${suffix}@example.com`;
  const users: string[] = [];
  const downloadIds: string[] = [];

  async function call(
    method: string,
    path: string,
    body?: unknown,
    cookie?: string,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        // Each call from its own address, so the form limit isn't shared.
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }
  const token = (url: string) => new URL(url).searchParams.get("token") ?? "";
  const lastTo = (email: string) =>
    sent.filter((m) => m.email === email).at(-1);
  async function account(name: string) {
    const response = await call("POST", "/api/auth/sign-up/email", {
      email: address(name),
      name,
      password: "correct-horse-battery-staple",
    });
    const result = await ok(response);
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id as string, cookie };
  }
  const human = { elapsedMs: 4000, nickname: "" };

  try {
    // Sign up: a pending subscriber and one confirmation email.
    const reader = address("Reader");
    const signup = await ok(
      await call("POST", "/api/audience/subscribe", {
        email: ` ${reader} `,
        source: "footer",
        consent: "Email me when a new version ships.",
        page: "/pricing?plan=pro",
        referrer: "https://news.example.org/post",
        utm: { source: "newsletter", campaign: "launch" },
        ...human,
      }),
    );
    assert.deepEqual(signup, { result: "sent" });
    const lower = reader.toLowerCase();
    let [row] = await db
      .select()
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, lower));
    assert.equal(row?.status, "pending");
    assert.equal(row?.source, "footer");
    assert.equal(row?.firstPage, "/pricing");
    assert.equal(row?.referrer, "news.example.org");
    assert.equal(row?.utmCampaign, "launch");
    assert.equal(row?.consentText, "Email me when a new version ships.");
    const confirmation = lastTo(lower);
    assert.equal(confirmation?.transactionalId, "tpl-confirm");
    assert.match(
      confirmation?.dataVariables.url ?? "",
      /\/email\/confirm\?token=/,
    );
    assert.match(
      confirmation?.dataVariables.unsubscribeUrl ?? "",
      /\/email\/unsubscribe\?token=/,
    );
    // Tokens are stored hashed, never as sent.
    const confirmToken = token(confirmation?.dataVariables.url ?? "");
    assert.notEqual(row?.confirmTokenHash, confirmToken);

    // Signing up again straight away, even twice at once, doesn't send a
    // second email.
    await Promise.all(
      [0, 1].map(async () =>
        ok(
          await call("POST", "/api/audience/subscribe", {
            email: reader,
            consent: "Email me",
            ...human,
          }),
        ),
      ),
    );
    assert.equal(sent.filter((m) => m.email === lower).length, 1);

    // A bad link is a 404; the real one confirms, and again is harmless.
    assert.equal(
      (
        await call("POST", "/api/audience/confirm", {
          token: "not-a-real-token-at-all",
        })
      ).status,
      404,
    );
    // Only the call that confirms says so, so the goal counts once.
    for (const confirmedNow of [true, undefined])
      assert.deepEqual(
        await ok(
          await call("POST", "/api/audience/confirm", { token: confirmToken }),
        ),
        {
          email: lower,
          status: "confirmed",
          ...(confirmedNow ? { confirmedNow } : {}),
        },
      );
    assert.deepEqual(synced.at(-1), {
      email: lower,
      subscribed: true,
      source: "footer",
    });
    // Loops hears once, with the source, so a loop there can start from it.
    assert.deepEqual(
      events.filter((event) => event.email === lower),
      [
        {
          email: lower,
          eventName: "subscribed",
          eventProperties: { source: "footer" },
        },
      ],
    );
    // Confirmed: signing up again changes nothing and says so.
    assert.deepEqual(
      await ok(
        await call("POST", "/api/audience/subscribe", {
          email: reader,
          consent: "Email me",
          ...human,
        }),
      ),
      { result: "already" },
    );

    // Unsubscribe without signing in, idempotent; the old confirm link
    // can't sign them back up; the same link can undo it.
    const unsubscribeToken = token(
      confirmation?.dataVariables.unsubscribeUrl ?? "",
    );
    for (let i = 0; i < 2; i++)
      assert.deepEqual(
        await ok(
          await call("POST", "/api/audience/unsubscribe", {
            token: unsubscribeToken,
          }),
        ),
        { email: lower, status: "unsubscribed" },
      );
    assert.deepEqual(synced.at(-1), { email: lower, subscribed: false });
    assert.equal(
      (
        await ok(
          await call("POST", "/api/audience/confirm", { token: confirmToken }),
        )
      ).status,
      "unsubscribed",
    );
    assert.equal(
      (
        await ok(
          await call("POST", "/api/audience/resubscribe", {
            token: unsubscribeToken,
          }),
        )
      ).status,
      "confirmed",
    );
    // RFC 8058: a POST to the one-click address with the token in the query.
    await ok(
      await app.request(
        `/api/audience/unsubscribe/one-click?token=${unsubscribeToken}`,
        {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            [CLIENT_IP_HEADER]: "198.51.100.9",
          },
          body: "List-Unsubscribe=One-Click",
        },
      ),
    );
    [row] = await db
      .select()
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, lower));
    assert.equal(row?.status, "unsubscribed");
    assert.ok(row?.unsubscribedAt);

    // Signing up again clears the old unsubscribe.
    await ok(
      await call("POST", "/api/audience/subscribe", {
        email: reader,
        consent: "Email me again",
        ...human,
      }),
    );
    [row] = await db
      .select()
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, lower));
    assert.equal(row?.status, "pending");
    assert.equal(row?.unsubscribedAt, null);
    await ok(
      await call("POST", "/api/audience/unsubscribe", {
        token: unsubscribeToken,
      }),
    );

    // An address that never confirmed isn't in Loops, so unsubscribing it
    // doesn't add it there.
    const stranger = address("stranger");
    await ok(
      await call("POST", "/api/audience/subscribe", {
        email: stranger,
        consent: "Email me",
        ...human,
      }),
    );
    const syncedBefore = synced.length;
    await ok(
      await call("POST", "/api/audience/unsubscribe", {
        token: token(lastTo(stranger)?.dataVariables.unsubscribeUrl ?? ""),
      }),
    );
    assert.equal(synced.length, syncedBefore);

    // Bots: the honeypot, a form sent too fast, or one without timing are
    // answered as a success and stored nowhere.
    for (const bot of [
      { nickname: "spam", elapsedMs: 5000 },
      { elapsedMs: 50 },
      {},
    ]) {
      const email = address(`bot${Object.keys(bot).length}`);
      assert.deepEqual(
        await ok(
          await call("POST", "/api/audience/subscribe", {
            email,
            consent: "Email me",
            ...bot,
          }),
        ),
        { result: "sent" },
      );
      await ok(
        await call("POST", "/api/audience/contact", {
          name: "Bot",
          email,
          message: "Buy now",
          ...bot,
        }),
      );
    }
    const bots = await db
      .select()
      .from(schema.subscribers)
      .where(ilike(schema.subscribers.email, `bot%-${suffix}@example.com`));
    assert.equal(bots.length, 0);
    const botEnquiries = await db
      .select()
      .from(schema.enquiries)
      .where(ilike(schema.enquiries.email, `bot%-${suffix}@example.com`));
    assert.equal(botEnquiries.length, 0);
    // Consent is required, and the address must be one.
    assert.equal(
      (
        await call("POST", "/api/audience/subscribe", {
          email: address("x"),
          consent: "",
          ...human,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", "/api/audience/subscribe", {
          email: "nope",
          consent: "Email me",
          ...human,
        })
      ).status,
      400,
    );

    // The contact form stores the enquiry and emails the owner.
    const asker = address("asker");
    await ok(
      await call("POST", "/api/audience/contact", {
        name: "Ada Asker",
        email: asker,
        company: "Analytical Engines",
        topic: "Billing",
        message: "How do refunds work?",
        page: "/contact",
        ...human,
      }),
    );
    const [enquiry] = await db
      .select()
      .from(schema.enquiries)
      .where(eq(schema.enquiries.email, asker));
    assert.equal(enquiry?.status, "new");
    assert.equal(enquiry?.message, "How do refunds work?");
    const notice = lastTo("owner@example.com");
    assert.equal(notice?.transactionalId, "tpl-enquiry");
    assert.equal(notice?.dataVariables.replyTo, asker);
    assert.equal(
      notice?.dataVariables.subject,
      "New enquiry from Ada Asker (Analytical Engines): Billing",
    );
    assert.match(
      notice?.dataVariables.url ?? "",
      new RegExp(enquiry?.id ?? ""),
    );

    // Admin routes: 401 signed out, 403 without the role.
    const boss = await account("audience-admin");
    const member = await account("audience-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, boss.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, boss.id));
    for (const [method, path] of [
      ["GET", "/api/admin/audience/overview"],
      ["GET", "/api/admin/audience/subscribers"],
      ["GET", "/api/admin/audience/subscribers/export"],
      ["GET", "/api/admin/audience/enquiries"],
      ["GET", "/api/admin/audience/downloads"],
      ["POST", "/api/admin/audience/downloads"],
      ["PATCH", `/api/admin/audience/enquiries/${enquiry?.id}`],
    ] as const) {
      const body = method === "GET" ? undefined : {};
      assert.equal((await call(method, path, body)).status, 401, path);
      assert.equal(
        (await call(method, path, body, member.cookie)).status,
        403,
        path,
      );
    }

    // A download, asked for with the consent box ticked.
    const slug = `guide-${suffix}`;
    const download = await ok(
      await call(
        "POST",
        "/api/admin/audience/downloads",
        {
          slug,
          title: "The setup guide",
          description: "Twelve pages on going live.",
          url: "https://files.example.com/setup.pdf",
        },
        boss.cookie,
      ),
      201,
    );
    downloadIds.push(download.id);
    assert.equal(
      (
        await call(
          "POST",
          "/api/admin/audience/downloads",
          { slug, title: "Again", url: "/guides" },
          boss.cookie,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await call(
          "POST",
          "/api/admin/audience/downloads",
          { slug: `x-${suffix}`, title: "Bad", url: "javascript:alert(1)" },
          boss.cookie,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", "/api/audience/downloads/request", {
          slug: "no-such-download",
          email: address("lead"),
          ...human,
        })
      ).status,
      404,
    );
    const lead = address("lead");
    await ok(
      await call("POST", "/api/audience/downloads/request", {
        slug,
        email: lead,
        consent: "Send me new guides too.",
        page: "/guides",
        ...human,
      }),
    );
    const delivery = lastTo(lead);
    assert.equal(delivery?.transactionalId, "tpl-download");
    assert.equal(delivery?.dataVariables.title, "The setup guide");
    const opened = await ok(
      await call("POST", "/api/audience/downloads/open", {
        token: token(delivery?.dataVariables.url ?? ""),
      }),
    );
    assert.deepEqual(opened, {
      title: "The setup guide",
      description: "Twelve pages on going live.",
      url: "https://files.example.com/setup.pdf",
      confirmed: true,
    });
    const [request] = await db
      .select()
      .from(schema.downloadRequests)
      .where(eq(schema.downloadRequests.downloadId, download.id));
    assert.ok(request?.sentAt);
    const firstOpen = request?.firstOpenedAt;
    assert.ok(firstOpen);
    // A second open keeps the first time.
    await ok(
      await call("POST", "/api/audience/downloads/open", {
        token: token(delivery?.dataVariables.url ?? ""),
      }),
    );
    const [again] = await db
      .select()
      .from(schema.downloadRequests)
      .where(eq(schema.downloadRequests.id, request.id));
    assert.equal(again?.firstOpenedAt?.getTime(), firstOpen.getTime());
    const [leadRow] = await db
      .select()
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, lead));
    assert.equal(leadRow?.status, "confirmed");
    assert.equal(leadRow?.source, `download:${slug}`);

    // Without the box ticked, the address gets the file and nothing else.
    const quiet = address("quiet");
    await ok(
      await call("POST", "/api/audience/downloads/request", {
        slug,
        email: quiet,
        ...human,
      }),
    );
    await ok(
      await call("POST", "/api/audience/downloads/open", {
        token: token(lastTo(quiet)?.dataVariables.url ?? ""),
      }),
    );
    const [quietRow] = await db
      .select()
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, quiet));
    assert.equal(quietRow?.status, "pending");
    assert.equal(quietRow?.consentAt, null);

    // Admin reads: filters, the CSV and the overview.
    const list = await ok(
      await call(
        "GET",
        `/api/admin/audience/subscribers?q=${suffix}&source=download:${slug}`,
        undefined,
        boss.cookie,
      ),
    );
    assert.deepEqual(
      list.subscribers.map((s: { email: string }) => s.email),
      [lead],
    );
    assert.equal(list.subscribers[0].downloads, 1);
    const everyone = await ok(
      await call(
        "GET",
        `/api/admin/audience/subscribers?q=${suffix}`,
        undefined,
        boss.cookie,
      ),
    );
    // The download-only address isn't a subscriber.
    assert.equal(
      everyone.subscribers.some((s: { email: string }) => s.email === quiet),
      false,
    );
    const exported = await call(
      "GET",
      `/api/admin/audience/subscribers/export?q=${encodeURIComponent(lower)}&status=unsubscribed`,
      undefined,
      boss.cookie,
    );
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get("content-type") ?? "", /text\/csv/);
    assert.match(
      exported.headers.get("content-disposition") ?? "",
      /attachment; filename="subscribers-/,
    );
    const lines = (await exported.text()).split("\r\n");
    assert.equal(lines[0]?.split(",")[0], "email");
    assert.equal(lines.length, 2);
    assert.ok(lines[1]?.startsWith(`${lower},unsubscribed,footer,`));
    const overview = await ok(
      await call("GET", "/api/admin/audience/overview", undefined, boss.cookie),
    );
    assert.equal(overview.daily.length, 30);
    assert.ok(overview.sources.includes("footer"));
    assert.ok(overview.totals.newEnquiries >= 1);
    // The paywall's browser link has its own template and never falls back to
    // the download's, so it's off here.
    assert.deepEqual(overview.email, {
      confirmation: true,
      download: true,
      enquiry: true,
      paywallLink: false,
      audienceSync: true,
    });
    const detail = await ok(
      await call(
        "GET",
        `/api/admin/audience/downloads/${download.id}`,
        undefined,
        boss.cookie,
      ),
    );
    assert.equal(detail.requests, 2);
    assert.equal(detail.opened, 2);

    // Handling an enquiry is a recorded admin change.
    const handled = await ok(
      await call(
        "PATCH",
        `/api/admin/audience/enquiries/${enquiry?.id}`,
        { status: "handled" },
        boss.cookie,
      ),
    );
    assert.equal(handled.status, "handled");
    assert.ok(handled.handledAt);
    const [entry] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, enquiry?.id ?? ""));
    assert.equal(entry?.action, "enquiry.status_changed");
    // The owner's email links to the enquiry by id.
    assert.equal(
      (
        await ok(
          await call(
            "GET",
            `/api/admin/audience/enquiries/${enquiry?.id}`,
            undefined,
            boss.cookie,
          ),
        )
      ).status,
      "handled",
    );

    // Erasing a subscriber removes their requests too.
    await ok(
      await call(
        "DELETE",
        `/api/admin/audience/subscribers/${leadRow?.id}`,
        undefined,
        boss.cookie,
      ),
      204,
    );
    const left = await db
      .select()
      .from(schema.downloadRequests)
      .where(eq(schema.downloadRequests.subscriberId, leadRow?.id ?? ""));
    assert.equal(left.length, 0);
    assert.deepEqual(forgotten, [leadRow?.email]);

    // "Email me this" on a tool: the result's link, with only the tool's
    // number inputs, on the download template while the tool's isn't set.
    const calc = address("Calc").toLowerCase();
    await ok(
      await call("POST", "/api/audience/tools/email", {
        slug: "ab-test-sample-size",
        query: "daily=4000&variants=3&daily=9&note=<b>hi</b>&x=javascript:1",
        email: calc,
        page: "/tools/ab-test-sample-size",
        ...human,
      }),
    );
    const result = lastTo(calc);
    assert.equal(result?.transactionalId, "tpl-download");
    assert.equal(
      result?.dataVariables.url,
      "http://localhost:4300/tools/ab-test-sample-size?daily=4000&variants=3",
    );
    assert.equal(
      result?.dataVariables.title,
      "A/B test sample size and duration calculator",
    );
    const [calcRow] = await db
      .select()
      .from(schema.subscribers)
      .where(eq(schema.subscribers.email, calc));
    assert.equal(calcRow?.source, "tool:ab-test-sample-size");
    assert.equal(calcRow?.consentAt, null);
    // With the box ticked, the link confirms first, then opens the result.
    const keen = address("Keen").toLowerCase();
    await ok(
      await call("POST", "/api/audience/tools/email", {
        slug: "saas-revenue-calculator",
        query: "price=49&churn=3.5",
        email: keen,
        consent: "Also send me new tools.",
        ...human,
      }),
    );
    const keenLink = new URL(lastTo(keen)?.dataVariables.url ?? "");
    assert.equal(keenLink.pathname, "/email/confirm");
    assert.equal(
      keenLink.searchParams.get("next"),
      "/tools/saas-revenue-calculator?price=49&churn=3.5",
    );
    assert.equal(
      (
        await ok(
          await call("POST", "/api/audience/confirm", {
            token: keenLink.searchParams.get("token"),
          }),
        )
      ).confirmedNow,
      true,
    );
    assert.deepEqual(events.at(-1), {
      email: keen,
      eventName: "subscribed",
      eventProperties: { source: "tool:saas-revenue-calculator" },
    });
    // Only the site's tools.
    assert.equal(
      (
        await call("POST", "/api/audience/tools/email", {
          slug: "nope",
          email: calc,
          ...human,
        })
      ).status,
      400,
    );

    // The forms share one budget per address; past it, a 429. Bot-shaped
    // posts, so nothing is stored while the budget runs down.
    const flood = (attempt: number) =>
      app.request("/api/audience/subscribe", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: env.APP_ORIGIN,
          "user-agent": browser,
          [CLIENT_IP_HEADER]: "203.0.113.7",
        },
        body: JSON.stringify({
          email: address(`flood${attempt}`),
          consent: "Yes please",
          nickname: "bot",
          elapsedMs: 4000,
        }),
      });
    for (let attempt = 0; attempt < audienceLimits.publicPosts; attempt++)
      assert.equal((await flood(attempt)).status, 200);
    assert.equal((await flood(audienceLimits.publicPosts)).status, 429);
  } finally {
    await db
      .delete(schema.subscribers)
      .where(ilike(schema.subscribers.email, `%-${suffix}@example.com`));
    await db
      .delete(schema.enquiries)
      .where(ilike(schema.enquiries.email, `%-${suffix}@example.com`));
    if (downloadIds.length)
      await db
        .delete(schema.downloads)
        .where(inArray(schema.downloads.id, downloadIds));
    if (users.length) {
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
  }
});
