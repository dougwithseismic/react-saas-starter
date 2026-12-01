import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  type FormSubmitResult,
  type OverlayChecks,
  type OverlayList,
  type OverlaySettings,
  type OverlaySummary,
  overlayHref,
  type Page,
  type SiteOverlay,
  type SitePage,
  type SubmissionList,
  type WebhookEndpointCreated,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { overlayRoutes } from "../../src/modules/overlays/routes.js";
import type { Overlays } from "../../src/modules/overlays/service.js";
import { createPageSchedules } from "../../src/modules/pages/schedules.js";
import { createPages } from "../../src/modules/pages/service.js";
import { testIp } from "./client-ip.js";

// Overlays (PRD 79, part C; PRD 88), against a database: admins make them
// from the gallery's starters and publish them with their forms, a public
// page carries the ones it shows or links to, and a form inside one records
// it with the answer and in the webhook.

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

async function waitFor<T>(
  check: () => T | undefined | null | false,
  what: string,
  ms = 5_000,
): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("admins make overlays, pages carry them, and forms in them say so", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    WEBHOOKS_ALLOW_LOCAL: "on",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const pageIds: string[] = [];
  const formIds: string[] = [];
  const endpointIds: string[] = [];

  // The webhook's receiver.
  const hooks: string[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      hooks.push(Buffer.concat(chunks).toString("utf8"));
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("ok");
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const receiver = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function signup(name: string) {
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

  try {
    const admin = await signup("overlay-admin");
    const member = await signup("overlay-member");
    const viewer = await signup("overlay-viewer");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // Only admins list, make or preview overlays.
    assert.equal((await call("GET", "/api/admin/overlays")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/overlays", member.cookie)).status,
      403,
    );
    for (const someone of [member, viewer])
      assert.equal(
        (
          await call("POST", "/api/admin/overlays", someone.cookie, {
            starter: "newsletter",
          })
        ).status,
        403,
      );
    for (const body of [{ title: " " }, { starter: "promo" }])
      assert.equal(
        (await call("POST", "/api/admin/overlays", admin.cookie, body)).status,
        400,
      );
    // The old body made a blank modal whatever its kind: refused, saying
    // what to send.
    const old = await call("POST", "/api/admin/overlays", admin.cookie, {
      title: `Old ${suffix}`,
      kind: "banner",
    });
    assert.equal(old.status, 400);
    assert.match(
      ((await old.json()) as { error: { message: string } }).error.message,
      /doesn't take "kind".*"starter": "blank-banner"/,
    );

    // Two pages: one that links to the promotion, one the signup shows on.
    async function page(name: string, content?: unknown) {
      const created = await ok<Page>(
        await call("POST", "/api/admin/pages", admin.cookie, {
          title: name,
          slug: `${name}-${suffix}`,
        }),
        201,
      );
      pageIds.push(created.id);
      if (content)
        await ok(
          await call("PATCH", `/api/admin/pages/${created.id}`, admin.cookie, {
            content,
          }),
        );
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${created.id}/publish`,
          admin.cookie,
        ),
      );
      return created;
    }

    // A newsletter overlay makes its own draft form, named after it.
    const signupOverlay = await ok<OverlaySummary>(
      await call("POST", "/api/admin/overlays", admin.cookie, {
        title: `Newsletter ${suffix}`,
        starter: "newsletter",
      }),
      201,
    );
    pageIds.push(signupOverlay.id);
    assert.equal(signupOverlay.name, `newsletter-${suffix}`);
    assert.equal(signupOverlay.status, "draft");
    assert.equal(signupOverlay.settings?.triggers.exitIntent, true);
    const draft = await ok<Page>(
      await call("GET", `/api/admin/pages/${signupOverlay.id}`, admin.cookie),
    );
    const formNode = Object.values(draft.content).find(
      (node) => (node as { props?: { formId?: string } }).props?.formId,
    ) as { props: { formId: string } } | undefined;
    assert.ok(formNode, "the starter has a Form");
    const formId = formNode.props.formId;
    formIds.push(formId);
    const form = await ok<{
      slug: string;
      status: string;
      name: string;
      screens: { success?: Record<string, { props?: { href?: string } }> };
    }>(await call("GET", `/api/admin/forms/${formId}`, admin.cookie));
    assert.equal(form.status, "draft");
    assert.equal(form.name, `Newsletter ${suffix}`);
    // Asked once, in an overlay (PRD 95): its Thank you has no Send another.
    const thanks = Object.values(form.screens.success ?? {});
    assert.ok(thanks.length > 0, "the form has its own Thank you screen");
    assert.ok(
      thanks.every((node) => node.props?.href !== "#form-reset"),
      "no Send another",
    );
    // Made with the overlay, it's in the form's own history.
    const formLog = () =>
      db
        .select({
          action: schema.auditLog.action,
          targetLabel: schema.auditLog.targetLabel,
          details: schema.auditLog.details,
          requestId: schema.auditLog.requestId,
        })
        .from(schema.auditLog)
        .where(eq(schema.auditLog.targetId, formId));
    const made = (await formLog()).find(
      (entry) => entry.action === "form.created",
    );
    assert.equal(made?.targetLabel, `Newsletter ${suffix}`);

    // A promotion, then another of the same name, which gets a name of its own.
    const promo = await ok<OverlaySummary>(
      await call("POST", "/api/admin/overlays", admin.cookie, {
        title: `Promo ${suffix}`,
        starter: "top-bar",
      }),
      201,
    );
    pageIds.push(promo.id);
    assert.equal(promo.settings?.kind, "banner");
    assert.equal(promo.settings?.position, "top");
    assert.equal(promo.settings?.triggers.delay, 1);
    // It sits over the page: one that pushes it down moves it as it arrives.
    assert.equal(promo.settings?.banner.push, false);
    const twin = await ok<OverlaySummary>(
      await call("POST", "/api/admin/overlays", admin.cookie, {
        title: `promo ${suffix}`,
      }),
      201,
    );
    pageIds.push(twin.id);
    assert.equal(twin.title, `promo ${suffix} 2`);
    assert.equal(twin.name, `promo-${suffix}-2`);
    assert.equal(twin.settings?.kind, "modal");
    // A starter without a title takes its own name; a chosen form is used
    // as it is, and one that's gone is refused.
    const demo = await ok<OverlaySummary>(
      await call("POST", "/api/admin/overlays", admin.cookie, {
        starter: "book-demo",
        formId,
      }),
      201,
    );
    pageIds.push(demo.id);
    assert.match(demo.title, /^Book a demo/);
    assert.equal(demo.settings?.kind, "drawer");
    const demoDraft = await ok<Page>(
      await call("GET", `/api/admin/pages/${demo.id}`, admin.cookie),
    );
    assert.ok(JSON.stringify(demoDraft.content).includes(formId));
    const forms = await db
      .select({ id: schema.forms.id })
      .from(schema.forms)
      .where(eq(schema.forms.name, demo.title));
    assert.equal(forms.length, 0, "no second form for it");
    assert.equal(
      (
        await call("POST", "/api/admin/overlays", admin.cookie, {
          starter: "newsletter",
          formId: crypto.randomUUID(),
        })
      ).status,
      400,
    );

    // Overlays have their own list; Pages leaves them out.
    const list = await ok<OverlayList>(
      await call("GET", "/api/admin/overlays", admin.cookie),
    );
    const listed = list.overlays.map((item) => item.id);
    for (const id of [signupOverlay.id, promo.id, twin.id])
      assert.ok(listed.includes(id));
    const pagesList = await ok<{ pages: Page[] }>(
      await call("GET", "/api/admin/pages", admin.cookie),
    );
    assert.ok(!pagesList.pages.some((item) => item.id === promo.id));

    const linking = await page("ovl-link", {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: ["cta"],
      },
      cta: {
        type: { resolvedName: "Button" },
        props: { label: "See the offer", href: overlayHref(promo.name) },
        nodes: [],
        parent: "ROOT",
      },
    });
    const shown = await page("ovl-shown");
    // A published page links to the promotion, so it can open without a
    // trigger of its own.
    assert.equal(
      (
        await ok<OverlayChecks>(
          await call(
            "GET",
            `/api/admin/overlays/${promo.id}/checks`,
            admin.cookie,
          ),
        )
      ).linked,
      true,
    );

    // Settings are saved with the overlay's root and checked like content.
    async function saveSettings(
      id: string,
      change: (settings: OverlaySettings) => OverlaySettings,
    ) {
      const current = await ok<Page>(
        await call("GET", `/api/admin/pages/${id}`, admin.cookie),
      );
      const root = current.content.ROOT as { props: Record<string, unknown> };
      const content = {
        ...current.content,
        ROOT: {
          ...root,
          props: {
            ...root.props,
            overlay: change(root.props.overlay as OverlaySettings),
          },
        },
      };
      return call("PATCH", `/api/admin/pages/${id}`, admin.cookie, {
        content,
      });
    }
    const unclosable = await saveSettings(signupOverlay.id, (settings) => ({
      ...settings,
      closeButton: false,
      closeOnEscape: false,
    }));
    assert.equal(unclosable.status, 400);
    assert.match(await unclosable.text(), /always close it/);

    // The frame's style is checked like a block's.
    const current = await ok<Page>(
      await call("GET", `/api/admin/pages/${signupOverlay.id}`, admin.cookie),
    );
    const framed = (style: unknown) =>
      call("PATCH", `/api/admin/pages/${signupOverlay.id}`, admin.cookie, {
        content: {
          ...current.content,
          ROOT: {
            ...current.content.ROOT,
            props: {
              ...(current.content.ROOT as { props: object }).props,
              style,
            },
          },
        },
      });
    assert.equal(
      (await framed({ desktop: { background: "url(https://x.test/a.png)" } }))
        .status,
      400,
    );
    await ok(
      await framed({
        desktop: { borderRadius: "24px", padding: "32px" },
        phone: { padding: "20px" },
      }),
    );

    // Before publishing, the checks say what would stop it working: pages
    // it names that are gone, and its draft form. They don't refuse it.
    await ok(
      await saveSettings(signupOverlay.id, (settings) => ({
        ...settings,
        pages: {
          show: "only",
          include: [`/ovl-shown-${suffix}`, `/gone-${suffix}`],
          exclude: [],
        },
      })),
    );
    const checksPath = `/api/admin/overlays/${signupOverlay.id}/checks`;
    const { countryHeader, ...checks } = await ok<OverlayChecks>(
      await call("GET", checksPath, admin.cookie),
    );
    assert.deepEqual(checks, {
      linked: false,
      missingTargets: [`/gone-${suffix}`],
      forms: [{ id: formId, name: `Newsletter ${suffix}`, status: "draft" }],
    });
    // Whether the site reads a country header, for the country warning.
    assert.equal(typeof countryHeader, "boolean");
    assert.equal((await call("GET", checksPath, viewer.cookie)).status, 200);
    assert.equal((await call("GET", checksPath, member.cookie)).status, 403);
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/overlays/${shown.id}/checks`,
          admin.cookie,
        )
      ).status,
      404,
    );
    const formStatus = async () =>
      (await ok<OverlayChecks>(await call("GET", checksPath, admin.cookie)))
        .forms[0]?.status;
    const overlayStatus = async () =>
      (
        await ok<Page>(
          await call(
            "GET",
            `/api/admin/pages/${signupOverlay.id}`,
            admin.cookie,
          ),
        )
      ).status;

    // A scheduled publish can't ask to publish its draft form with it, so
    // it's refused, saying why.
    const later = (n: number) => new Date(Date.now() + n * 60_000);
    const schedules = createPageSchedules(db, {
      pages: createPages(db),
      now: () => later(5),
    });
    await createPageSchedules(db, { pages: createPages(db) }).set(
      admin.id,
      signupOverlay.id,
      { action: "publish", at: later(3).toISOString() },
    );
    assert.equal((await schedules.run()).failed, 1);
    assert.match(
      (await schedules.get(signupOverlay.id)).publish?.failure ?? "",
      new RegExp(`form “Newsletter ${suffix}” is still a draft`),
    );
    assert.equal(await overlayStatus(), "draft");

    // Publish both: the overlay and its draft form, in one transaction. A
    // form that isn't on it is refused, and then neither goes live.
    const publishPath = `/api/admin/pages/${signupOverlay.id}/publish`;
    const stray = await call("POST", publishPath, admin.cookie, {
      forms: [formId, crypto.randomUUID()],
    });
    assert.equal(stray.status, 400);
    assert.match(await stray.text(), /isn't on it any more/);
    assert.equal(await formStatus(), "draft");
    assert.equal(await overlayStatus(), "draft");
    assert.equal(
      (
        await call("POST", publishPath, admin.cookie, {
          forms: [formId],
          also: true,
        })
      ).status,
      400,
    );
    const both = await ok<Page>(
      await call("POST", publishPath, admin.cookie, { forms: [formId] }),
    );
    assert.equal(both.status, "published");
    assert.equal(await formStatus(), "live");
    // The failed schedule went with it, as a publish by hand replaces one.
    assert.equal((await schedules.get(signupOverlay.id)).publish, null);
    // The overlay's publish names the form, and the form's history has its
    // own entry from the same request.
    const overlayLog = await db
      .select({
        action: schema.auditLog.action,
        details: schema.auditLog.details,
        requestId: schema.auditLog.requestId,
      })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, signupOverlay.id));
    const pagePublished = overlayLog.find(
      (entry) => entry.action === "page.published",
    );
    assert.deepEqual(pagePublished?.details.forms, [formId]);
    const formPublished = (await formLog()).find(
      (entry) => entry.action === "form.published",
    );
    assert.equal(formPublished?.targetLabel, `Newsletter ${suffix}`);
    assert.equal(formPublished?.details.with, signupOverlay.id);
    assert.equal(formPublished?.requestId, pagePublished?.requestId);
    // The promotion opens from a link only, so it shows on no page by itself.
    await ok(
      await saveSettings(promo.id, (settings) => ({
        ...settings,
        triggers: { ...settings.triggers, delay: null },
      })),
    );
    await ok(
      await call("POST", `/api/admin/pages/${promo.id}/publish`, admin.cookie),
    );

    // A page carries the overlays it shows, and those its links open.
    const site = (slug: string) =>
      call("GET", `/api/pages?path=${encodeURIComponent(`/${slug}`)}`);
    const onShown = await ok<SitePage>(await site(shown.slug));
    const carried = (data: SitePage) =>
      (data.overlays ?? []).map((item: SiteOverlay) => item.id);
    assert.ok(carried(onShown).includes(signupOverlay.id));
    assert.ok(!carried(onShown).includes(promo.id));
    const signupThere = onShown.overlays?.find(
      (item) => item.id === signupOverlay.id,
    );
    assert.equal(signupThere?.targeted, true);
    assert.equal(signupThere?.title, `Newsletter ${suffix}`);
    assert.equal(signupThere?.name, signupOverlay.name);
    const onLinking = await ok<SitePage>(await site(linking.slug));
    assert.ok(carried(onLinking).includes(promo.id));
    assert.ok(!carried(onLinking).includes(signupOverlay.id));
    assert.equal(
      onLinking.overlays?.find((item) => item.id === promo.id)?.targeted,
      false,
    );
    // An overlay has no address of its own.
    assert.equal(
      (await call("GET", `/api/pages?path=/overlays/${promo.name}`)).status,
      404,
    );

    // Preview on page: an admin gets the draft, whatever its triggers.
    const preview = await ok<SiteOverlay>(
      await call("GET", `/api/admin/overlays/${twin.id}/preview`, admin.cookie),
    );
    assert.equal(preview.id, twin.id);
    assert.equal(preview.settings.kind, "modal");
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/overlays/${twin.id}/preview`,
          member.cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/overlays/${shown.id}/preview`,
          admin.cookie,
        )
      ).status,
      404,
    );

    // A form inside an overlay records it, in the inbox and the webhook.
    const hook = await ok<WebhookEndpointCreated>(
      await call("POST", `/api/admin/forms/${formId}/webhooks`, admin.cookie, {
        url: `${receiver}/hook`,
      }),
      201,
    );
    endpointIds.push(hook.id);
    const submit = (email: string, overlay?: string) =>
      call("POST", `/api/forms/${form.slug}/submissions`, undefined, {
        elapsedMs: 6000,
        nickname: "",
        page: `/ovl-shown-${suffix}`,
        answers: { email, consent: true },
        ...(overlay ? { overlay } : {}),
      });
    const sent = await ok<FormSubmitResult>(
      await submit(`ada-${suffix}@example.com`, signupOverlay.id),
    );
    assert.ok(sent.ok);
    const payload = JSON.parse(
      await waitFor(() => hooks[0], "the webhook"),
    ) as {
      data: { submission: { context: { overlay?: unknown } } };
    };
    assert.deepEqual(payload.data.submission.context.overlay, {
      id: signupOverlay.id,
      title: `Newsletter ${suffix}`,
    });
    // Not an overlay, or not a published one: nothing is recorded.
    await ok(await submit(`bob-${suffix}@example.com`, shown.id));
    await ok(await submit(`cy-${suffix}@example.com`, twin.id));
    const inbox = await ok<SubmissionList>(
      await call("GET", `/api/admin/forms/${formId}/submissions`, admin.cookie),
    );
    const byEmail = (email: string) =>
      inbox.submissions.find(
        (item) => item.answers.email === `${email}-${suffix}@example.com`,
      );
    assert.deepEqual(byEmail("ada")?.context.overlay, {
      id: signupOverlay.id,
      title: `Newsletter ${suffix}`,
    });
    assert.equal(byEmail("bob")?.context.overlay ?? null, null);
    assert.equal(byEmail("cy")?.context.overlay ?? null, null);
    const csv = await call(
      "GET",
      `/api/admin/forms/${formId}/submissions/export`,
      admin.cookie,
    );
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), new RegExp(`Newsletter ${suffix}`));

    // Unpublished, the promotion leaves the page that linked to it.
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${promo.id}/unpublish`,
        admin.cookie,
      ),
    );
    const after = await ok<SitePage>(await site(linking.slug));
    assert.ok(!carried(after).includes(promo.id));

    // Making one is in the audit log.
    const audited = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, signupOverlay.id));
    assert.ok(audited.some((row) => row.action === "overlay.created"));

    // The visitor's country, from the header the proxy adds; unknown without.
    const countries = overlayRoutes(auth, {} as Overlays, {
      countryHeader: async () => "cf-ipcountry",
    });
    const country = async (headers: Record<string, string>) =>
      (
        (await (
          await countries.request("/site/country", { headers })
        ).json()) as { country: string | null }
      ).country;
    assert.equal(await country({ "cf-ipcountry": "de" }), "DE");
    assert.equal(await country({}), null);
    assert.equal(await country({ "cf-ipcountry": "XX" }), null);
    const unset = await call("GET", "/api/site/country");
    assert.equal(unset.status, 200);
    assert.equal(unset.headers.get("cache-control"), "private, no-store");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (endpointIds.length)
      await db
        .delete(schema.webhookEndpoints)
        .where(inArray(schema.webhookEndpoints.id, endpointIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
