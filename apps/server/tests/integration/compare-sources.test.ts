import assert from "node:assert/strict";
import test from "node:test";
import {
  compareLinkCreatedSchema,
  comparePageSideDataSchema,
  compareShareSchema,
  editSide,
  pagePreviewLinkListSchema,
  readOnlyMessage,
  siteParts,
  siteStylesStateSchema,
  variantSide,
  versionSide,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// Compare (PRD 110, part B), against a database: an agent's suggested edit
// and an experiment's variants as sides (a product test's with its
// product, part C), and share links that open two sides for someone signed
// out.
test("compare: suggested edits, experiment variants and share links", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const pageIds: string[] = [];
  const experimentIds: string[] = [];
  const productIds: string[] = [];
  // The site's header, as it was, to put back after.
  let headerBefore: typeof schema.pages.$inferSelect | undefined;
  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function errorOf(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return (
      (await response.json()) as { error: { code?: string; message: string } }
    ).error;
  }
  async function signup(name: string, role?: "admin" | "viewer") {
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
    if (role) {
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    }
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  const tree = (heading: string, extra: Record<string, unknown> = {}) => ({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes: [
        "heading",
        ...Object.entries(extra)
          .filter(([, node]) => (node as { parent?: string }).parent === "ROOT")
          .map(([id]) => id),
      ],
    },
    heading: {
      type: { resolvedName: "Heading" },
      props: { text: heading, level: 1 },
      nodes: [],
      parent: "ROOT",
    },
    ...extra,
  });
  const heading = (data: { page: { content: unknown } }) =>
    (data.page.content as { heading: { props: { text: string } } }).heading
      .props.text;
  const side = async (path: string, cookie?: string) =>
    comparePageSideDataSchema.parse(await ok(await call("GET", path, cookie)));

  try {
    const admin = await signup("sources-admin", "admin");
    const demo = await signup("sources-demo", "viewer");
    const member = await signup("sources-member");

    // A published page whose draft has moved on, with a members-only
    // section in the draft; another page; and one never published.
    const pageId = crypto.randomUUID();
    const otherId = crypto.randomUUID();
    const draftOnlyId = crypto.randomUUID();
    pageIds.push(pageId, otherId, draftOnlyId);
    const secret = `Members secret ${suffix}`;
    await db.insert(schema.pages).values([
      {
        id: pageId,
        slug: `sources-${suffix}`,
        title: "Pricing, edited",
        content: tree("Simple pricing", {
          paid: {
            type: { resolvedName: "Locked" },
            isCanvas: true,
            props: { rule: { paid: true }, otherwise: "hide", paywall: null },
            nodes: ["inner"],
            parent: "ROOT",
          },
          inner: {
            type: { resolvedName: "Text" },
            props: { text: secret },
            nodes: [],
            parent: "paid",
          },
        }),
        published: {
          title: "Pricing",
          description: "",
          content: tree("Plans for teams"),
        },
        publishedAt: new Date(),
      },
      {
        id: otherId,
        slug: `sources-other-${suffix}`,
        title: "Other",
        content: tree("Other"),
        published: { title: "Other", description: "", content: tree("Other") },
        publishedAt: new Date(),
      },
      {
        id: draftOnlyId,
        slug: `sources-draft-${suffix}`,
        title: "Launch",
        content: tree("Coming soon"),
      },
    ]);
    // A header with a draft and a live copy that differ.
    [headerBefore] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.slug, siteParts.header));
    const headerCopies = {
      title: "Header, edited",
      content: tree("Header draft"),
      published: { title: "Header", description: "", content: tree("Header") },
      publishedAt: new Date(),
    };
    let headerId = headerBefore?.id;
    if (headerBefore)
      await db
        .update(schema.pages)
        .set(headerCopies)
        .where(eq(schema.pages.id, headerBefore.id));
    else {
      headerId = crypto.randomUUID();
      pageIds.push(headerId);
      await db
        .insert(schema.pages)
        .values({ id: headerId, slug: siteParts.header, ...headerCopies });
    }
    assert.ok(headerId);
    const styles = siteStylesStateSchema.parse(
      await ok(await call("GET", "/api/admin/site/styles", admin.cookie)),
    );
    const path = (id: string, side: string) =>
      `/api/admin/compare/pages/${id}/${side}`;

    // --- Suggested edits -------------------------------------------------
    const field = (key: string, before: string, text: string) => ({
      key,
      sectionId: "s",
      sectionLabel: "Hero",
      label: "Heading",
      before,
      text,
      status: "pending" as const,
    });
    const editId = `edit-${suffix}`;
    const staleId = `edit-stale-${suffix}`;
    const decidedId = `edit-decided-${suffix}`;
    const otherEditId = `edit-other-${suffix}`;
    await db.insert(schema.pageEdits).values([
      {
        id: editId,
        pageId,
        status: "pending",
        note: "Say who it's for",
        fields: [field("heading:text", "Simple pricing", "Pricing for teams")],
        baseUpdatedAt: new Date(),
      },
      // Read from a draft that has moved on since: nothing applies.
      {
        id: staleId,
        pageId,
        status: "pending",
        note: "Older",
        fields: [field("heading:text", "Old heading", "Never shown")],
        baseUpdatedAt: new Date(),
      },
      {
        id: decidedId,
        pageId,
        status: "declined",
        note: "Declined",
        fields: [
          {
            ...field("heading:text", "Simple pricing", "No"),
            status: "declined",
          },
        ],
        baseUpdatedAt: new Date(),
      },
      {
        id: otherEditId,
        pageId: otherId,
        status: "pending",
        note: "Another page's",
        fields: [field("heading:text", "Other", "Changed")],
        baseUpdatedAt: new Date(),
      },
    ]);
    // Read as the page editor reads: 401 signed out, 403 for a member.
    assert.equal(
      (await call("GET", path(pageId, editSide(editId)))).status,
      401,
    );
    assert.equal(
      (await call("GET", path(pageId, editSide(editId)), member.cookie)).status,
      403,
    );
    const proposal = await side(path(pageId, editSide(editId)), demo.cookie);
    assert.equal(proposal.kind, "proposal");
    assert.equal(heading(proposal), "Pricing for teams");
    assert.equal(proposal.page.title, "Pricing, edited");
    assert.deepEqual(proposal.styles, styles.draft);
    assert.equal(proposal.header?.title, "Header, edited");
    // The draft itself is untouched.
    const [stored] = await db
      .select({ content: schema.pages.content })
      .from(schema.pages)
      .where(eq(schema.pages.id, pageId));
    assert.equal(
      heading({ page: stored as { content: unknown } }),
      "Simple pricing",
    );
    assert.equal(
      heading(await side(path(pageId, editSide(staleId)), admin.cookie)),
      "Simple pricing",
    );
    for (const [id, why] of [
      [decidedId, /already decided/],
      [otherEditId, /doesn't exist/],
      [`missing-${suffix}`, /doesn't exist/],
    ] as const) {
      const refused = await errorOf(
        await call("GET", path(pageId, editSide(id)), admin.cookie),
        404,
      );
      assert.match(refused.message, why, id);
    }

    // --- Experiment variants ---------------------------------------------
    const pageTestId = `exp-page-${suffix}`;
    const blockTestId = `exp-block-${suffix}`;
    const otherTestId = `exp-other-${suffix}`;
    const unpublishedTestId = `exp-unpub-${suffix}`;
    const experiment = (id: string, kind: string, onPage: string) => ({
      id,
      name: id,
      kind,
      status: "draft",
      allocation: "split",
      goal: {},
      pageId: onPage,
    });
    experimentIds.push(pageTestId, blockTestId, otherTestId, unpublishedTestId);
    await db
      .insert(schema.experiments)
      .values([
        experiment(pageTestId, "page", pageId),
        experiment(blockTestId, "block", headerId),
        experiment(otherTestId, "block", otherId),
        experiment(unpublishedTestId, "page", draftOnlyId),
      ]);
    const variant = (
      experimentId: string,
      key: string,
      name: string,
      content: unknown = null,
    ) => ({
      id: `${experimentId}-${key}`,
      experimentId,
      key,
      name,
      weight: 50,
      position: key.charCodeAt(0) - 97,
      content: content as Record<string, unknown> | null,
    });
    await db
      .insert(schema.experimentVariants)
      .values([
        variant(pageTestId, "a", "Control"),
        variant(pageTestId, "b", "Bold promise", tree("Ship twice as fast")),
        variant(blockTestId, "a", "Header control"),
        variant(blockTestId, "b", "Header with offer"),
        variant(otherTestId, "a", "Other control"),
        variant(unpublishedTestId, "a", "Launch control"),
      ]);
    // A page test: the control is what's live, another variant its own
    // tree, between the published header and footer.
    const control = await side(
      path(pageId, variantSide(pageTestId, "a")),
      admin.cookie,
    );
    assert.equal(control.kind, "variant");
    assert.equal(heading(control), "Plans for teams");
    assert.deepEqual(control.styles, styles.published);
    assert.equal(control.header?.title, "Header");
    assert.equal(control.arms, undefined);
    const bold = await side(
      path(pageId, variantSide(pageTestId, "b")),
      demo.cookie,
    );
    assert.equal(heading(bold), "Ship twice as fast");
    // A section test in the header shows on any page, its arm picked.
    for (const id of [pageId, otherId]) {
      const offer = await side(
        path(id, variantSide(blockTestId, "b")),
        admin.cookie,
      );
      assert.deepEqual(offer.arms, { [blockTestId]: "b" });
      assert.equal(offer.header?.title, "Header");
    }
    // A test of one product's page (PRD 93, part D2) shows that product on
    // every side, as visitors see it (PRD 110, part C); a product they
    // can't see leaves the page as it shows with none.
    const productId = `cmp-product-${suffix}`;
    const hiddenId = `cmp-hidden-${suffix}`;
    productIds.push(productId, hiddenId);
    await db.insert(schema.storeProducts).values([
      { id: productId, slug: productId, title: "Trail shoe", status: "active" },
      { id: hiddenId, slug: hiddenId, title: "Prototype" },
    ]);
    const productTestId = `exp-product-${suffix}`;
    const hiddenTestId = `exp-hidden-${suffix}`;
    experimentIds.push(productTestId, hiddenTestId);
    await db.insert(schema.experiments).values([
      { ...experiment(productTestId, "page", otherId), productId },
      { ...experiment(hiddenTestId, "page", otherId), productId: hiddenId },
    ]);
    await db
      .insert(schema.experimentVariants)
      .values([
        variant(productTestId, "a", "Shoe control"),
        variant(productTestId, "b", "Shoe story", tree("Built for mud")),
        variant(hiddenTestId, "a", "Prototype control"),
      ]);
    for (const key of ["a", "b"]) {
      const shown = await side(
        path(otherId, variantSide(productTestId, key)),
        demo.cookie,
      );
      assert.equal(shown.store?.kind, "product", key);
      assert.equal(shown.store?.product?.title, "Trail shoe", key);
      assert.equal(shown.store?.preview, undefined, key);
    }
    assert.equal(
      heading(
        await side(
          path(otherId, variantSide(productTestId, "b")),
          admin.cookie,
        ),
      ),
      "Built for mud",
    );
    for (const sideId of [variantSide(hiddenTestId, "a"), "live", "draft"])
      assert.equal(
        (await side(path(otherId, sideId), admin.cookie)).store,
        undefined,
        sideId,
      );

    // A section test on another page, a missing variant and a page that
    // isn't published are 404; a variant needs admin like the rest.
    for (const [id, sideId, why] of [
      [pageId, variantSide(otherTestId, "a"), /doesn't run on this page/],
      [pageId, variantSide(pageTestId, "c"), /doesn't exist/],
      [draftOnlyId, variantSide(unpublishedTestId, "a"), /isn't published/],
    ] as const) {
      const refused = await errorOf(
        await call("GET", path(id, sideId), admin.cookie),
        404,
      );
      assert.match(refused.message, why, sideId);
    }
    assert.equal(
      (
        await call(
          "GET",
          path(pageId, variantSide(pageTestId, "b")),
          member.cookie,
        )
      ).status,
      403,
    );
    for (const bad of ["x.a.z", "x..b", "e.", "x.a"])
      assert.equal(
        (await call("GET", path(pageId, bad), admin.cookie)).status,
        400,
        bad,
      );

    // --- Share links -----------------------------------------------------
    const linksPath = `/api/admin/compare/pages/${pageId}/links`;
    const pair = { before: "draft", after: "live", expiresInDays: 1 };
    // Making one is an admin's write: signed out 401, a member 403, and
    // the read-only demo account is refused.
    assert.equal((await call("POST", linksPath, undefined, pair)).status, 401);
    assert.equal(
      (await call("POST", linksPath, member.cookie, pair)).status,
      403,
    );
    assert.equal(
      (await errorOf(await call("POST", linksPath, demo.cookie, pair), 403))
        .message,
      readOnlyMessage,
    );
    // Both sides must draw now: another page's edit and a missing page are
    // 404, and a side that isn't one is 400.
    assert.equal(
      (
        await call("POST", linksPath, admin.cookie, {
          before: "draft",
          after: editSide(otherEditId),
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/compare/pages/missing-${suffix}/links`,
          admin.cookie,
          pair,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await call("POST", linksPath, admin.cookie, {
          before: "draft",
          after: "published",
        })
      ).status,
      400,
    );
    const made = compareLinkCreatedSchema.parse(
      await ok(await call("POST", linksPath, admin.cookie, pair), 201),
    );
    assert.equal(made.path, `/preview/compare/${made.token}`);
    assert.deepEqual(made.link.compare, { before: "draft", after: "live" });
    const day = 24 * 60 * 60_000;
    assert.ok(
      Math.abs(Date.parse(made.link.expiresAt) - Date.now() - day) < 60_000,
    );
    // Audited with its id, expiry and sides, never its token.
    const [audited] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "page.compare_link_created"),
          eq(schema.auditLog.targetId, pageId),
        ),
      );
    assert.deepEqual(audited?.details, {
      linkId: made.link.id,
      expiresAt: made.link.expiresAt,
      before: "draft",
      after: "live",
    });
    assert.ok(!JSON.stringify(audited?.details).includes(made.token));
    // Listed and revoked with the page's preview links.
    const listed = pagePreviewLinkListSchema.parse(
      await ok(
        await call(
          "GET",
          `/api/admin/pages/${pageId}/preview-links`,
          admin.cookie,
        ),
      ),
    );
    assert.deepEqual(
      listed.links.find((link) => link.id === made.link.id)?.compare,
      { before: "draft", after: "live" },
    );

    // Anyone with the link: the names of its two sides, then each side.
    const sharePath = `/api${made.path}`;
    const metaResponse = await call("GET", sharePath);
    const meta = compareShareSchema.parse(await ok(metaResponse));
    assert.equal(meta.title, "Pricing, edited");
    assert.deepEqual(meta.before, { kind: "draft", label: "Draft" });
    assert.deepEqual(meta.after, { kind: "live", label: "Live" });
    assert.equal(meta.expiresAt, made.link.expiresAt);
    for (const response of [metaResponse]) {
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
      assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    }
    const beforeResponse = await call("GET", `${sharePath}/before`);
    assert.equal(
      beforeResponse.headers.get("cache-control"),
      "private, no-store",
    );
    const before = comparePageSideDataSchema.parse(await ok(beforeResponse));
    assert.equal(before.kind, "draft");
    assert.equal(heading(before), "Simple pricing");
    // Members-only content is sealed, as a preview link seals it.
    assert.equal(before.paywalled, true);
    assert.doesNotMatch(JSON.stringify(before), new RegExp(secret));
    const after = await side(`${sharePath}/after`);
    assert.equal(after.kind, "live");
    assert.equal(heading(after), "Plans for teams");

    // The address can't widen it: a slot is all a frame may ask for, so a
    // side, a version or another page in its place is refused, and those
    // refusals aren't kept either.
    for (const other of [
      "draft",
      "live",
      versionSide("x"),
      editSide(editId),
      `before/${otherId}`,
      "..%2Fbefore",
    ]) {
      const refused = await call("GET", `${sharePath}/${other}`);
      assert.ok(
        refused.status === 400 || refused.status === 404,
        `${other}: ${refused.status}`,
      );
      assert.equal(refused.headers.get("cache-control"), "private, no-store");
    }
    // A compare link never opens the draft on its own, and a draft's link
    // never opens a compare.
    assert.equal(
      (await errorOf(await call("GET", `/api/preview/${made.token}`), 404))
        .code,
      "PREVIEW_NOT_FOUND",
    );
    const draftLink = (await ok(
      await call(
        "POST",
        `/api/admin/pages/${pageId}/preview-links`,
        admin.cookie,
        {},
      ),
      201,
    )) as { token: string };
    for (const path of [
      `/api/preview/compare/${draftLink.token}`,
      `/api/preview/compare/${draftLink.token}/before`,
    ])
      assert.equal(
        (await errorOf(await call("GET", path), 404)).code,
        "PREVIEW_NOT_FOUND",
      );
    assert.equal(
      (await errorOf(await call("GET", "/api/preview/compare/nope"), 404)).code,
      "PREVIEW_NOT_FOUND",
    );

    // A shared suggested edit, until it's decided: the link still opens,
    // naming what it was, and that side says it no longer draws.
    const proposed = compareLinkCreatedSchema.parse(
      await ok(
        await call("POST", linksPath, admin.cookie, {
          before: "draft",
          after: editSide(editId),
        }),
        201,
      ),
    );
    assert.equal(proposed.link.expiresAt.length > 0, true);
    const proposedMeta = compareShareSchema.parse(
      await ok(await call("GET", `/api${proposed.path}`)),
    );
    assert.deepEqual(proposedMeta.after, {
      kind: "proposal",
      label: "Suggested edit",
    });
    assert.equal(
      heading(await side(`/api${proposed.path}/after`)),
      "Pricing for teams",
    );
    await db
      .update(schema.pageEdits)
      .set({ status: "declined" })
      .where(eq(schema.pageEdits.id, editId));
    assert.deepEqual(
      compareShareSchema.parse(
        await ok(await call("GET", `/api${proposed.path}`)),
      ).after,
      { kind: "proposal", label: "No longer available" },
    );
    assert.equal((await call("GET", `/api${proposed.path}/after`)).status, 404);

    // Revoked: 410 for the view and its frames, still never kept.
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/pages/${pageId}/preview-links/${made.link.id}`,
          admin.cookie,
        )
      ).status,
      204,
    );
    for (const path of [sharePath, `${sharePath}/before`]) {
      const revoked = await call("GET", path);
      assert.equal((await errorOf(revoked, 410)).code, "PREVIEW_REVOKED");
      assert.equal(revoked.headers.get("cache-control"), "private, no-store");
    }
    // Expired: 410.
    await db
      .update(schema.pagePreviewLinks)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.pagePreviewLinks.id, proposed.link.id));
    for (const path of [`/api${proposed.path}`, `/api${proposed.path}/before`])
      assert.equal(
        (await errorOf(await call("GET", path), 410)).code,
        "PREVIEW_EXPIRED",
      );
  } finally {
    if (headerBefore) {
      const { title, content, published, publishedAt } = headerBefore;
      await db
        .update(schema.pages)
        .set({ title, content, published, publishedAt })
        .where(eq(schema.pages.id, headerBefore.id));
    }
    if (experimentIds.length)
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.id, experimentIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
