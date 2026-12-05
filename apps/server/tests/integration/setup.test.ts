import assert from "node:assert/strict";
import test from "node:test";
import type { SetupChecklist } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { installSampleActivity } from "../../src/modules/mcp-analytics/samples.js";
import { createSetup } from "../../src/modules/setup/service.js";

const secrets = {
  STRIPE_SECRET_KEY: "sk_test_setupchecklistsecret123",
  STRIPE_WEBHOOK_SECRET: "whsec_setupchecklistsecret456",
  RESEND_API_KEY: "re_setupchecklistsecret789",
  GITHUB_CLIENT_SECRET: "github_setupchecklistsecret000",
};

test("Admin → Setup says what's done and what's left, without secrets", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    ...secrets,
    STRIPE_PRICE_PRO: "price_pro",
    GITHUB_CLIENT_ID: "github-id",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];

  async function account(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  const get = (cookie?: string) =>
    app.request("/api/admin/setup", { headers: cookie ? { cookie } : {} });

  try {
    assert.equal((await get()).status, 401);
    const member = await account("setup-member");
    assert.equal((await get(member.cookie)).status, 403);

    const admin = await account("setup-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    const response = await get(admin.cookie);
    assert.equal(response.status, 200);
    const text = await response.text();
    for (const [name, value] of Object.entries(secrets))
      assert.ok(!text.includes(value), `${name} leaked into the checklist`);
    const checklist: SetupChecklist = JSON.parse(text);
    const item = (id: string) => {
      const found = checklist.items.find((entry) => entry.id === id);
      assert.ok(found, `no ${id} item`);
      return found;
    };

    assert.equal(item("database").status, "done");
    assert.match(item("database").detail, /^\d+ migrations applied$/);
    // A fresh admin has no passkey, and the step-up is on by default.
    assert.equal(item("passkey").status, "missing");
    assert.equal(item("stripe").status, "missing");
    assert.equal(item("stripe").detail, "Test mode · 1 of 2 prices");
    assert.equal(item("email").status, "missing");
    assert.equal(item("email").detail, "Not set: EMAIL_FROM");
    assert.equal(item("email").step, "Set EMAIL_FROM.");
    assert.equal(item("magic-link").status, "optional");
    assert.equal(item("social").status, "done");
    assert.equal(item("social").detail, "GitHub");
    assert.equal(item("demo").status, "optional");
    assert.equal(item("mcp").status, "optional");
    for (const entry of checklist.items) {
      assert.ok(entry.unlocks.length > 0, `${entry.id} says what it unlocks`);
      assert.ok(entry.handbook, `${entry.id} links to the handbook`);
      if (entry.status === "done") continue;
      assert.ok(entry.step, `${entry.id} says what to do`);
    }
    assert.equal(
      checklist.missing,
      checklist.items.filter((entry) => entry.status === "missing").length,
    );

    // With everything required set, a live key and an https address.
    const ready = await createSetup(db, {
      ...env,
      NODE_ENV: "production",
      APP_ORIGIN: "http://example.com",
      STRIPE_SECRET_KEY: "sk_live_x",
      STRIPE_PRICE_TEAM: ["price_team"],
      ADMIN_PASSKEY_STEP_UP: "off",
      EMAIL_FROM: "Acme <hello@mail.example.com>",
    }).checklist(admin.id);
    const readyItem = (id: string) =>
      ready.items.find((entry) => entry.id === id);
    assert.equal(readyItem("origin")?.status, "missing");
    assert.equal(readyItem("stripe")?.status, "done");
    assert.equal(readyItem("stripe")?.detail, "Live mode · 2 of 2 prices");
    assert.equal(readyItem("stripe")?.step, null);
    // Yearly shows on pricing, but no plan has a yearly price (PRD 125).
    assert.equal(readyItem("stripe-yearly")?.status, "missing");
    assert.equal(
      readyItem("stripe-yearly")?.detail,
      "Yearly shows for Pro and Team, and checkout can't sell it",
    );
    assert.match(
      readyItem("stripe-yearly")?.step ?? "",
      /^Set STRIPE_PRICE_PRO_YEARLY and STRIPE_PRICE_TEAM_YEARLY, or set/,
    );
    const yearly = await createSetup(db, {
      ...env,
      STRIPE_PRICE_PRO_YEARLY: ["price_pro_yearly"],
    }).checklist(admin.id);
    const yearlyItem = yearly.items.find(
      (entry) => entry.id === "stripe-yearly",
    );
    assert.equal(
      yearlyItem?.detail,
      "Yearly shows for Team, and checkout can't sell it",
    );
    assert.match(yearlyItem?.step ?? "", /^Set STRIPE_PRICE_TEAM_YEARLY, or/);
    const both = await createSetup(db, {
      ...env,
      STRIPE_PRICE_PRO_YEARLY: ["price_pro_yearly"],
      STRIPE_PRICE_TEAM_YEARLY: ["price_team_yearly"],
    }).checklist(admin.id);
    const bothItem = both.items.find((entry) => entry.id === "stripe-yearly");
    assert.equal(bothItem?.status, "done");
    assert.equal(bothItem?.detail, "Pro and Team sold monthly or yearly");
    assert.equal(bothItem?.step, null);
    // Without Stripe's key, checkout is off anyway.
    const keyless = await createSetup(db, {
      ...env,
      STRIPE_SECRET_KEY: undefined,
    }).checklist(admin.id);
    assert.equal(
      keyless.items.find((entry) => entry.id === "stripe-yearly")?.status,
      "optional",
    );
    assert.equal(readyItem("passkey")?.status, "optional");
    // Email sends; without the webhook secret, bounces don't come back.
    assert.equal(readyItem("email")?.status, "done");
    assert.equal(
      readyItem("email")?.detail,
      "From Acme <hello@mail.example.com> through Resend · bounces aren't reported back",
    );
    assert.match(readyItem("email")?.step ?? "", /RESEND_WEBHOOK_SECRET/);
    assert.equal(readyItem("magic-link")?.status, "done");
    // Uploads in production need a bucket or a folder on a volume.
    assert.equal(item("media").status, "optional");
    assert.equal(readyItem("media")?.status, "missing");
    assert.match(readyItem("media")?.step ?? "", /S3_BUCKET.*MEDIA_DIR/);
    const bucketed = await createSetup(db, {
      ...env,
      NODE_ENV: "production",
      S3_BUCKET: "media",
      S3_ENDPOINT: "https://storage.railway.app",
      S3_ACCESS_KEY_ID: "id",
      S3_SECRET_ACCESS_KEY: "secret",
    }).checklist(admin.id);
    const bucketItem = bucketed.items.find((entry) => entry.id === "media");
    assert.equal(bucketItem?.status, "done");
    assert.equal(bucketItem?.detail, "In a bucket");

    // "Connect an agent" is done once an admin has an access token or an
    // agent has called a tool over MCP. Checked in a transaction that's
    // rolled back, so other tests' tokens and calls don't count.
    const rollback = new Error("rollback");
    await db
      .transaction(async (tx) => {
        const scoped = tx as unknown as typeof db;
        const agentItem = async () =>
          (await createSetup(scoped, env).checklist(admin.id)).items.find(
            (entry) => entry.id === "agent",
          );
        await tx
          .delete(schema.agentToolCalls)
          .where(eq(schema.agentToolCalls.source, "mcp"));
        await tx.delete(schema.apikey);
        const none = await agentItem();
        assert.equal(none?.status, "optional");
        assert.equal(none?.title, "Connect an agent");
        assert.match(none?.step ?? "", /Account → Tokens/);
        // Sample agent activity (PRD 113, part A2) is no agent of theirs.
        await installSampleActivity(tx, { at: new Date() });
        assert.equal((await agentItem())?.status, "optional");
        // A member's token doesn't count; an admin's does.
        const at = new Date();
        const token = (referenceId: string) => ({
          id: crypto.randomUUID(),
          referenceId,
          key: crypto.randomUUID(),
          createdAt: at,
          updatedAt: at,
        });
        await tx.insert(schema.apikey).values(token(member.id));
        assert.equal((await agentItem())?.status, "optional");
        await tx.insert(schema.apikey).values(token(admin.id));
        const withToken = await agentItem();
        assert.equal(withToken?.status, "done");
        assert.equal(withToken?.step, null);
        await tx.delete(schema.apikey);
        await tx.insert(schema.agentToolCalls).values({
          id: crypto.randomUUID(),
          tool: "get_page_text",
          userId: admin.id,
          audience: "admin",
          source: "mcp",
          ok: true,
          durationMs: 3,
        });
        assert.equal((await agentItem())?.detail, "An agent has called a tool");
        throw rollback;
      })
      .catch((error: unknown) => {
        if (error !== rollback) throw error;
      });
    // Nothing in Setup mentions a model key.
    assert.ok(!/anthropic|model key|api key for/i.test(text));

    // A read-only viewer is never told a passkey is needed.
    const viewer = await createSetup(db, env).checklist(admin.id, "viewer");
    assert.equal(
      viewer.items.find((entry) => entry.id === "passkey")?.status,
      "optional",
    );
    // Nor which of Stripe's settings are missing: the public demo account
    // is a viewer, and the store's checkout preview keeps them from it too
    // (PRD 104). An admin is told.
    const viewerItem = (id: string) =>
      viewer.items.find((entry) => entry.id === id);
    for (const id of ["stripe", "stripe-yearly", "store-checkout"])
      assert.equal(
        viewerItem(id)?.step,
        "An admin sets Stripe's keys on the server.",
        id,
      );
    assert.doesNotMatch(JSON.stringify(viewer), /STRIPE_/);
    assert.equal(
      item("stripe").step,
      "Set STRIPE_PRICE_PRO and STRIPE_PRICE_TEAM.",
    );
    assert.equal(
      item("store-checkout").step,
      "Set STRIPE_PUBLISHABLE_KEY (test mode first).",
    );
    const viewerAccount = await account("setup-viewer");
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewerAccount.id));
    const asViewer = await get(viewerAccount.cookie);
    assert.equal(asViewer.status, 200);
    assert.doesNotMatch(await asViewer.text(), /STRIPE_/);

    // The store's checkout without the publishable key is off: visitors
    // see its preview (the default), or, switched off, no buying at all.
    await db
      .transaction(async (tx) => {
        const scoped = tx as unknown as typeof db;
        const storeItem = async () =>
          (await createSetup(scoped, env).checklist(admin.id)).items.find(
            (entry) => entry.id === "store-checkout",
          );
        await tx.delete(schema.storeSettings);
        assert.equal(
          (await storeItem())?.detail,
          "Off: visitors see a checkout preview and can't pay",
        );
        await tx.insert(schema.storeSettings).values({
          id: "store",
          currency: "GBP",
          pricesIncludeTax: true,
          checkoutPreview: false,
        });
        assert.equal(
          (await storeItem())?.detail,
          "Off: Add to cart and Buy now are hidden",
        );
        throw rollback;
      })
      .catch((error: unknown) => {
        if (error !== rollback) throw error;
      });
  } finally {
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
