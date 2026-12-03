import assert from "node:assert/strict";
import test from "node:test";
import type {
  FormConnect,
  FormDestination,
  FormDestinationTest,
  FormDetail,
  FormSubmitResult,
  OverlayChecks,
  OverlaySummary,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAlerts } from "../../src/modules/alerts/service.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createDestinations } from "../../src/modules/forms/destinations.js";
import { createWebhooks } from "../../src/modules/webhooks/service.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

// PRD 95: a form's "Email a download" step sends whoever fills it in the
// link to a download from Admin → Audience → Downloads, through the same
// email as the Gated download block. A starter's step starts with no
// download chosen, and its form can't go live until one is: its thank-you
// says the link is on its way.

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

async function waitFor<T>(
  check: () => Promise<T | undefined | null | false> | T | undefined | null,
  what: string,
  ms = 5_000,
): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value as T;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("a form's download step emails the link, and waits for a download to be chosen", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    ...testEmailEnv,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const emails: TransactionalEmail[] = [];
  const sendEmail = async (message: TransactionalEmail) => {
    emails.push(message);
  };
  const quiet = { warn() {}, error() {}, info() {} };
  const webhooks = createWebhooks(db, { allowLocal: true });
  const audience = createAudience(db, env, { logger: quiet, sendEmail });
  const alerts = createAlerts(db, { appOrigin: env.APP_ORIGIN });
  const destinations = createDestinations(db, env, {
    webhooks,
    audience,
    alerts,
    sendEmail,
  });
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    sendEmail: recordingEmail(env).send,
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
    undefined,
    alerts,
    webhooks,
    undefined,
    destinations,
  );

  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const formIds: string[] = [];
  const pageIds: string[] = [];
  let downloadId = "";

  const call = (
    method: string,
    path: string,
    body?: unknown,
    cookie?: string,
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }

  try {
    const email = `download-admin-${suffix}@example.com`;
    const signUp = await call("POST", "/api/auth/sign-up/email", {
      email,
      name: "Admin",
      password: "correct-horse-battery-staple",
    });
    const user = await ok<{ user: { id: string } }>(signUp);
    users.push(user.user.id);
    const cookie = signUp.headers.get("set-cookie")?.split(";")[0] ?? "";
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, user.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, user.user.id));

    // A starter that sends a download makes its form with the step, no
    // download chosen yet.
    const overlay = await ok<OverlaySummary>(
      await call(
        "POST",
        "/api/admin/overlays",
        { starter: "content-upgrade", title: `Upgrade ${suffix}` },
        cookie,
      ),
      201,
    );
    pageIds.push(overlay.id);
    const checks = await ok<OverlayChecks>(
      await call(
        "GET",
        `/api/admin/overlays/${overlay.id}/checks`,
        undefined,
        cookie,
      ),
    );
    const [made] = checks.forms;
    assert.ok(made);
    formIds.push(made.id);
    assert.equal(made.status, "draft");
    assert.equal(made.unchosenDownload, true);
    const base = `/api/admin/forms/${made.id}`;
    const connect = await ok<FormConnect>(
      await call("GET", `${base}/connect`, undefined, cookie),
    );
    assert.deepEqual(
      connect.destinations.map((item) => item.config),
      [{ kind: "download", slug: "" }],
    );
    assert.equal(connect.setup.download, true);
    const [step] = connect.destinations as [FormDestination];

    // Not live until it's chosen: neither on its own nor with the overlay.
    const alone = await call("POST", `${base}/publish`, {}, cookie);
    assert.equal(alone.status, 409);
    assert.match(
      ((await alone.json()) as { error: { message: string } }).error.message,
      /emails a download, but which one isn't chosen yet/,
    );
    const together = await call(
      "POST",
      `/api/admin/pages/${overlay.id}/publish`,
      { forms: [made.id] },
      cookie,
    );
    assert.equal(together.status, 409);
    const [still] = await db
      .select({ publishedAt: schema.pages.publishedAt })
      .from(schema.pages)
      .where(eq(schema.pages.id, overlay.id));
    assert.equal(still?.publishedAt, null);

    // A slug that isn't a download is refused.
    assert.equal(
      (
        await call(
          "PATCH",
          `${base}/destinations/${step.id}`,
          { config: { kind: "download", slug: `nothing-${suffix}` } },
          cookie,
        )
      ).status,
      400,
    );
    const download = await ok<{ id: string }>(
      await call(
        "POST",
        "/api/admin/audience/downloads",
        {
          slug: `guide-${suffix}`,
          title: "The guide",
          description: "",
          url: "https://files.example.com/guide.pdf",
        },
        cookie,
      ),
      201,
    );
    downloadId = download.id;
    await ok(
      await call(
        "PATCH",
        `${base}/destinations/${step.id}`,
        { config: { kind: "download", slug: `guide-${suffix}` } },
        cookie,
      ),
    );

    // A test checks it would go, without emailing anyone.
    const tested = await ok<FormDestinationTest>(
      await call("POST", `${base}/destinations/${step.id}/test`, {}, cookie),
    );
    assert.equal(tested.status, "sent");
    assert.equal(emails.length, 0);

    await ok(
      await call(
        "POST",
        `/api/admin/pages/${overlay.id}/publish`,
        { forms: [made.id] },
        cookie,
      ),
    );
    const detail = await ok<FormDetail>(
      await call("GET", base, undefined, cookie),
    );
    assert.equal(detail.status, "live");

    const visitor = `reader-${suffix}@example.com`;
    const sent = await ok<FormSubmitResult>(
      await call("POST", `/api/forms/${detail.slug}/submissions`, {
        elapsedMs: 6000,
        nickname: "",
        page: "/blog/a-post",
        answers: { email: visitor },
      }),
    );
    assert.ok(sent.ok && sent.id);
    const [mail] = await waitFor(() => {
      const list = emails.filter((item) => item.kind === "download");
      return list.length ? list : null;
    }, "the download email");
    assert.equal(mail?.email, visitor);
    assert.equal(mail?.title, "The guide");
    assert.match(
      mail?.url ?? "",
      /^http:\/\/localhost:4300\/email\/download\?token=/,
    );
    const requests = await db
      .select()
      .from(schema.downloadRequests)
      .where(eq(schema.downloadRequests.downloadId, downloadId));
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.source, `form:${detail.slug}`.slice(0, 60));
    assert.equal(requests[0]?.page, "/blog/a-post");
    assert.ok(requests[0]?.sentAt);
    const after = await ok<FormConnect>(
      await call("GET", `${base}/connect`, undefined, cookie),
    );
    assert.equal(after.destinations[0]?.lastStatus, "sent");

    // A download deleted since is skipped, saying why.
    await db
      .delete(schema.downloads)
      .where(eq(schema.downloads.id, downloadId));
    downloadId = "";
    await ok(
      await call("POST", `/api/forms/${detail.slug}/submissions`, {
        elapsedMs: 6000,
        nickname: "",
        answers: { email: `second-${suffix}@example.com` },
      }),
    );
    const skipped = await waitFor(async () => {
      const state = await ok<FormConnect>(
        await call("GET", `${base}/connect`, undefined, cookie),
      );
      const last = state.destinations[0];
      return last?.lastStatus === "skipped" ? last : null;
    }, "the skipped download");
    assert.match(skipped.lastError ?? "", /No download is called/);

    // The newsletter starter makes its consent step, so its "Check your
    // inbox" is true.
    const signup = await ok<OverlaySummary>(
      await call(
        "POST",
        "/api/admin/overlays",
        { starter: "newsletter", title: `Signup ${suffix}` },
        cookie,
      ),
      201,
    );
    pageIds.push(signup.id);
    const signupChecks = await ok<OverlayChecks>(
      await call(
        "GET",
        `/api/admin/overlays/${signup.id}/checks`,
        undefined,
        cookie,
      ),
    );
    const signupForm = signupChecks.forms[0]?.id ?? "";
    formIds.push(signupForm);
    assert.equal(signupChecks.forms[0]?.unchosenDownload, undefined);
    const signupConnect = await ok<FormConnect>(
      await call(
        "GET",
        `/api/admin/forms/${signupForm}/connect`,
        undefined,
        cookie,
      ),
    );
    assert.deepEqual(
      signupConnect.destinations.map((item) => item.config),
      [{ kind: "newsletter", field: "consent" }],
    );
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    if (downloadId)
      await db
        .delete(schema.downloads)
        .where(eq(schema.downloads.id, downloadId));
    await db
      .delete(schema.subscribers)
      .where(
        sql`${schema.subscribers.email} like ${`%-${suffix}@example.com`}`,
      );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
