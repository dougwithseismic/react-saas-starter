/*
 * The shared demo login never shows a real person (PRD 114). One
 * real-looking person goes into every table that holds people, then a
 * read-only account calls every admin GET route the app has (read from
 * `app.routes`, so a new route is swept the day it's added), the community
 * and workspace reads it can reach, and every agent tool it may use. None
 * may answer with the person's email, name, phone, address, IP address,
 * browser, payout details, invite token or anything they wrote. An admin
 * reading the same routes sees the person, so the seed is really read.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type AgentToolDescriptor,
  appEventNames,
  type FormDetail,
  formFields,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("the read-only demo login never shows a real person", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 600_000,
}, async (t) => {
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
  const tag = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const hex = () => crypto.randomUUID().replaceAll("-", "");

  // The real person, and what must never reach a viewer.
  const person = {
    name: "Margot Quillfeather",
    email: `margot.quillfeather.${tag}@fernmail.example`,
    phone: "+44 7700 900461",
    ip: "198.51.100.77",
    ua: `QuillfeatherBrowser/${tag}`,
    words: `Biscuit knows the plan ${tag}`,
    street: "12 Larkspur Mews",
    payout: `GB29 NWBK 6016 1331 ${tag.slice(0, 4)}`,
    token: `invitetoken${tag}`,
    click: `gclid${tag}`,
    // Their address on the course they were imported into from Teachable.
    imported: `mquill.${tag}@oldschool.example`,
  };
  const needles: [string, string][] = [
    ["email", person.email],
    ["name", person.name],
    ["surname", "Quillfeather"],
    ["phone", "900461"],
    ["IP address", person.ip],
    ["browser", person.ua],
    ["free text", "Biscuit knows"],
    ["address", "Larkspur"],
    ["payout details", "NWBK"],
    ["invite token", person.token],
    ["ad click", person.click],
    ["imported student's address", person.imported],
  ];
  const leaks: string[] = [];
  const found = (text: string) => {
    const lower = text.toLowerCase();
    return needles
      .filter(([, needle]) => lower.includes(needle.toLowerCase()))
      .map(([label]) => label);
  };
  const sweep = (where: string, text: string) => {
    const hits = found(text);
    if (!hits.length) return;
    // Where the first one is, to see what leaked it.
    const lower = text.toLowerCase();
    const at = Math.min(
      ...needles
        .map(([, needle]) => lower.indexOf(needle.toLowerCase()))
        .filter((index) => index >= 0),
    );
    leaks.push(
      `${where}: ${hits.join(", ")} in …${text.slice(Math.max(0, at - 80), at + 60)}…`,
    );
  };

  const users: string[] = [];
  const created = {
    orgs: [] as string[],
    forms: [] as string[],
    pages: [] as string[],
    spaces: [] as string[],
  };

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function signup(name: string, email = `${name}-${tag}@example.com`) {
    const response = await auth.api.signUpEmail({
      body: { email, name, password: "correct-horse-battery-staple" },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }

  const now = new Date();
  const days = (n: number) => new Date(now.getTime() + n * 86_400_000);
  const ids = {
    org: `org_${tag}`,
    sharedOrg: `org_shared_${tag}`,
    subscriber: `subscriber_${tag}`,
    download: `download_${tag}`,
    enquiry: `enquiry_${tag}`,
    sampleEnquiry: `sample_enquiry_sweep_${tag}`,
    submission: `submission_${tag}`,
    file: hex(),
    affiliate: `aff_${tag}`,
    commission: `commission_${tag}`,
    payout: `payout_${tag}`,
    invite: `invite_${tag}`,
    alert: `alert_${tag}`,
    endpoint: `wh_${tag}`,
    webhookEvent: `whevt_${tag}`,
    delivery: `whd_${tag}`,
    order: `order_${tag}`,
    course: `course_${tag}`,
    enrolment: `enrol_${tag}`,
    importedEnrolment: `enrol_import_${tag}`,
    courseImport: `import_${tag}`,
    audit: `audit_${tag}`,
    proposal: `proposal_${tag}`,
    toolCall: `call_${tag}`,
    automationRun: `autorun_${tag}`,
    appEvent: `appevt_${tag}`,
    hookRun: `hookrun_${tag}`,
    guardRun: `guard_${tag}`,
    metaEvent: `meta_${tag}`,
    thread: `thread_${tag}`,
    comment: `comment_${tag}`,
    viewerSession: `session_${tag}`,
  };

  try {
    const admin = await signup("sweep-admin");
    const viewer = await signup("sweep-viewer");
    const real = await signup(person.name, person.email);
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    const [viewerSession] = await db
      .select({ id: schema.session.id })
      .from(schema.session)
      .where(eq(schema.session.userId, viewer.id));
    assert.ok(viewerSession);

    /* The person, everywhere -------------------------------------------- */

    // Signed in from their own device, and on the demo login too (another
    // visitor using the shared account).
    await db
      .update(schema.session)
      .set({ ipAddress: person.ip, userAgent: person.ua })
      .where(eq(schema.session.userId, real.id));
    await db.insert(schema.session).values({
      id: ids.viewerSession,
      token: `token_${tag}`,
      userId: viewer.id,
      expiresAt: days(1),
      ipAddress: person.ip,
      userAgent: person.ua,
      createdAt: now,
      updatedAt: now,
    });

    // Their workspace on Pro, a workspace shared with the viewer, and an
    // invitation.
    await db.insert(schema.organization).values([
      {
        id: ids.org,
        name: "Quillfeather Studio",
        slug: `quillfeather-${tag}`,
        createdAt: now,
      },
      {
        id: ids.sharedOrg,
        name: `Sweep workspace ${tag}`,
        slug: `sweep-${tag}`,
        createdAt: now,
      },
    ]);
    created.orgs.push(ids.org, ids.sharedOrg);
    await db.insert(schema.member).values([
      {
        id: `member_${tag}_1`,
        organizationId: ids.org,
        userId: real.id,
        role: "owner",
        createdAt: now,
      },
      {
        id: `member_${tag}_2`,
        organizationId: ids.sharedOrg,
        userId: real.id,
        role: "owner",
        createdAt: now,
      },
      {
        id: `member_${tag}_3`,
        organizationId: ids.sharedOrg,
        userId: viewer.id,
        // An admin of it, so it reads the workspace's audit.
        role: "admin",
        createdAt: now,
      },
    ]);
    await db.insert(schema.invitation).values({
      id: `invitation_${tag}`,
      organizationId: ids.sharedOrg,
      email: person.email,
      role: "member",
      status: "pending",
      expiresAt: days(7),
      createdAt: now,
      inviterId: real.id,
    });
    await db.insert(schema.subscriptions).values([
      {
        id: `sub_${tag}`,
        organizationId: ids.org,
        stripeCustomerId: `cus_${tag}`,
        plan: "pro",
        status: "active",
        stripeEventAt: now,
      },
      {
        // Team has the workspace audit log.
        id: `sub_shared_${tag}`,
        organizationId: ids.sharedOrg,
        stripeCustomerId: `cus_shared_${tag}`,
        plan: "team",
        status: "active",
        stripeEventAt: now,
      },
    ]);

    // The launch checklist download (an address given only for it), and
    // the newsletter from a paywall's "Free with your email".
    await db.insert(schema.subscribers).values([
      {
        id: ids.subscriber,
        email: person.email,
        status: "confirmed",
        source: "launch-checklist",
        firstPage: `/launch?from=${person.email}`,
        referrer: `https://mail.example/?to=${person.email}`,
        utmCampaign: person.email,
        confirmTokenHash: `confirm_${tag}`,
        unsubscribeTokenHash: `unsubscribe_${tag}`,
        confirmedAt: now,
      },
      {
        id: `${ids.subscriber}_paywall`,
        email: `margot.quillfeather.${tag}+news@fernmail.example`,
        status: "confirmed",
        source: "paywall",
        consentText: "Send me the newsletter",
        consentAt: now,
        firstPage: "/guides/launch",
        confirmTokenHash: `confirm_${tag}_paywall`,
        unsubscribeTokenHash: `unsubscribe_${tag}_paywall`,
        confirmedAt: now,
      },
    ]);
    await db.insert(schema.downloads).values({
      id: ids.download,
      slug: `checklist-${tag}`,
      title: "Launch checklist",
      url: "https://files.example/checklist.pdf",
    });
    await db.insert(schema.downloadRequests).values({
      id: `download_request_${tag}`,
      downloadId: ids.download,
      subscriberId: ids.subscriber,
      tokenHash: `download_${tag}`,
      source: "launch-checklist",
      page: "/launch",
      sentAt: now,
    });
    await db.insert(schema.newsletterSuppressions).values({
      email: person.email,
      reason: "manual",
      detail: person.words,
      createdBy: real.id,
    });

    // An enquiry, and the demo's own sample one beside it.
    await db.insert(schema.enquiries).values([
      {
        id: ids.enquiry,
        name: person.name,
        email: person.email,
        company: "Quillfeather Ltd",
        website: "https://quillfeather.example",
        topic: "sales",
        message: `${person.words}. Call me on ${person.phone}.`,
        page: `/contact?email=${person.email}`,
      },
      {
        id: ids.sampleEnquiry,
        name: "Sam Sample",
        email: `sam.sample.${tag}@sample.example`,
        message: "A sample question",
      },
    ]);

    // A form's answers, with a file, and a "Was this helpful?" follow-up.
    const form = await ok<FormDetail>(
      await call("POST", "/api/admin/forms", admin.cookie, {
        name: `Sweep jobs ${tag}`,
        template: "job",
      }),
      201,
    );
    created.forms.push(form.id);
    const answers: Record<string, unknown> = {
      cv: [`${ids.file}/quillfeather-cv.pdf`],
    };
    for (const field of formFields(form.draft)) {
      const options = field.options ?? [];
      answers[field.key] =
        field.type === "email"
          ? person.email
          : field.type === "phone"
            ? person.phone
            : field.type === "select" || field.type === "radio"
              ? options[0]?.value
              : field.type === "checkboxes"
                ? options.slice(0, 1).map((option) => option.value)
                : field.type === "checkbox"
                  ? true
                  : field.type === "rating" || field.type === "number"
                    ? 4
                    : field.key === "name"
                      ? person.name
                      : field.key === "location"
                        ? person.street
                        : field.type === "url"
                          ? "https://quillfeather.example"
                          : person.words;
    }
    await db.insert(schema.formSubmissions).values({
      id: ids.submission,
      formId: form.id,
      status: "new",
      answers,
      email: person.email,
      searchText: `${person.name} ${person.email} ${person.words}`,
      userId: real.id,
      context: {
        page: `/jobs?email=${person.email}`,
        title: "Jobs",
        referrer: `https://mail.example/?to=${person.email}`,
        utm: { source: "newsletter", campaign: person.email },
        clickIds: { gclid: person.click },
        firstTouch: {
          landingPath: `/?ref=${person.email}`,
          referrer: null,
          utm: { content: person.email },
          firstSeenAt: now.toISOString(),
        },
        locale: "en-GB",
        device: "desktop",
        country: "GB",
        variants: [],
        userId: real.id,
        userEmail: person.email,
        spamReason: null,
        editedBy: { id: real.id, name: person.name, at: now.toISOString() },
      },
    });
    await db.insert(schema.formFiles).values({
      id: ids.file,
      formId: form.id,
      submissionId: ids.submission,
      fieldKey: "cv",
      name: "quillfeather-cv.pdf",
      mime: "application/pdf",
      size: 1200,
      key: `forms/${ids.file}`,
    });
    const feedback = await ok<FormDetail>(
      await call("POST", "/api/admin/forms", admin.cookie, {
        name: `Sweep feedback ${tag}`,
        template: "feedback",
      }),
      201,
    );
    created.forms.push(feedback.id);
    await db.insert(schema.formSubmissions).values({
      id: `${ids.submission}_feedback`,
      formId: feedback.id,
      answers: { score: 3, improve: person.words },
      context: {},
      email: person.email,
    });

    // An affiliate application, a commission on their workspace, a payout,
    // an invite and the alert it raised.
    await db.insert(schema.affiliates).values({
      id: ids.affiliate,
      userId: real.id,
      status: "applied",
      website: "https://quillfeather.example",
      pitch: person.words,
      groupId: "default",
      payoutMethod: "bank",
      payoutDetails: person.payout,
    });
    await db.insert(schema.affiliatePayouts).values({
      id: ids.payout,
      affiliateId: ids.affiliate,
      month: "2026-11",
      currency: "usd",
      amount: 380,
      method: "bank",
      reference: person.payout,
      paidAt: now,
      recordedBy: real.id,
    });
    await db.insert(schema.affiliateCommissions).values({
      id: ids.commission,
      affiliateId: ids.affiliate,
      organizationId: ids.org,
      invoiceId: `in_${tag}`,
      stripeEventId: `evt_${tag}`,
      currency: "usd",
      amountPaid: 1900,
      tax: 0,
      base: 1900,
      rateBasisPoints: 2000,
      earned: 380,
      amount: 380,
      status: "paid",
      earnedAt: now,
      approvesAt: now,
      payoutId: ids.payout,
      paidAt: now,
    });
    await db.insert(schema.affiliateInvites).values({
      id: ids.invite,
      token: person.token,
      email: person.email,
      groupId: "default",
      invitedBy: real.id,
      expiresAt: days(7),
    });
    await db.insert(schema.alertDeliveries).values({
      id: ids.alert,
      key: `affiliate.applied:${ids.affiliate}`,
      event: "affiliate.applied",
      title: `${person.name} applied to be an affiliate`,
      body: person.words,
      status: "sent",
    });

    // A webhook's delivery of their first payment.
    await db.insert(schema.webhookEndpoints).values({
      id: ids.endpoint,
      url: "https://hooks.example/crm",
      events: ["payment.first"],
      secret: `whsec_${tag}`,
      createdBy: real.id,
    });
    await db.insert(schema.webhookEvents).values({
      id: ids.webhookEvent,
      type: "payment.first",
      key: `payment.first:${tag}`,
      payload: {
        id: ids.webhookEvent,
        type: "payment.first",
        data: {
          customer: {
            name: person.name,
            email: person.email,
            phone: person.phone,
          },
        },
      },
    });
    await db.insert(schema.webhookDeliveries).values({
      id: ids.delivery,
      endpointId: ids.endpoint,
      eventId: ids.webhookEvent,
      status: "failed",
      attempts: 1,
      lastStatusCode: 500,
      lastError: `Rejected ${person.email}`,
    });
    await db.insert(schema.webhookAttempts).values({
      id: `${ids.delivery}_1`,
      deliveryId: ids.delivery,
      attempt: 1,
      statusCode: 500,
      responseSnippet: `{"error":"duplicate ${person.email} ${person.name}"}`,
      error: `Rejected ${person.email}`,
      durationMs: 120,
    });

    // A store order.
    await db.insert(schema.storeOrders).values({
      id: ids.order,
      status: "paid",
      currency: "usd",
      subtotal: 1900,
      total: 1900,
      email: person.email,
      name: person.name,
      phone: person.phone,
      country: "GB",
      shippingAddress: {
        name: person.name,
        line1: person.street,
        line2: null,
        city: "Bramblecombe",
        state: null,
        postalCode: "BR4 9QF",
        country: "GB",
      },
      attribution: {
        fbp: null,
        fbc: null,
        ip: person.ip,
        userAgent: person.ua,
        pageUrl: null,
        consent: null,
      },
      note: person.words,
      userId: real.id,
      paidAt: now,
    });
    await db.insert(schema.storeOrderEvents).values({
      id: `${ids.order}_note`,
      orderId: ids.order,
      kind: "note",
      message: person.words,
      actorId: real.id,
    });
    await db.insert(schema.metaEvents).values({
      id: ids.metaEvent,
      eventName: "Purchase",
      eventId: `event_${tag}`,
      payload: {
        user_data: {
          em: person.email,
          client_ip_address: person.ip,
          client_user_agent: person.ua,
        },
        custom_data: { value: 19, currency: "usd" },
      },
      status: "failed",
      lastError: `Meta refused ${person.email}`,
      orderId: ids.order,
    });

    // A student.
    await db.insert(schema.courses).values({
      id: ids.course,
      slug: `sweep-${tag}`,
      title: `Sweep course ${tag}`,
      status: "published",
      access: { free: true, email: false, plans: [], feature: null },
    });
    await db.insert(schema.courseEnrolments).values({
      id: ids.enrolment,
      courseId: ids.course,
      userId: real.id,
      source: "free",
    });
    // And the same person imported from Teachable under their old address
    // (PRD 99, part C2): the account the import made, its enrolment, and
    // the import, with their row still queued (it holds their name and
    // address until it's done) and one that failed.
    const imported = await signup(person.name, person.imported);
    await db.insert(schema.courseEnrolments).values({
      id: ids.importedEnrolment,
      courseId: ids.course,
      userId: imported.id,
      source: "import",
    });
    await db.insert(schema.courseImports).values({
      id: ids.courseImport,
      kind: "students",
      platform: "teachable",
      courseId: ids.course,
      status: "running",
      total: 2,
      createdBy: admin.id,
    });
    await db.insert(schema.courseImportRows).values([
      {
        importId: ids.courseImport,
        line: 2,
        status: "queued",
        data: {
          email: person.imported,
          name: person.name,
          enrolledAt: null,
          percent: 50,
          completedAt: null,
          completed: [],
        },
        reason: "Couldn't read a date, so today's is used.",
      },
      {
        importId: ids.courseImport,
        line: 3,
        status: "failed",
        reason:
          "Their account couldn't be made. Check the address and import the row again.",
      },
    ]);

    // The audit log, in their workspace too.
    await db.insert(schema.auditLog).values({
      id: ids.audit,
      createdAt: now,
      actorId: real.id,
      actorEmail: person.email,
      action: "organization.member_invited",
      targetType: "user",
      targetId: real.id,
      targetLabel: person.name,
      details: {
        email: person.email,
        name: person.name,
        note: person.words,
      },
      ipAddress: person.ip,
      userAgent: person.ua,
      organizationId: ids.sharedOrg,
    });

    // Agents: a proposal they asked for, and a call.
    await db.insert(schema.agentToolProposals).values({
      id: ids.proposal,
      tool: "draft_form",
      input: { name: person.name, email: person.email, note: person.words },
      userId: real.id,
      source: "mcp",
      ipAddress: person.ip,
      userAgent: person.ua,
      status: "failed",
      errorCode: "TOOL_ERROR",
      errorMessage: `No form for ${person.email}`,
      reason: person.words,
      decidedBy: real.id,
      decidedAt: now,
    });
    await db.insert(schema.agentToolCalls).values({
      id: ids.toolCall,
      tool: "get_form",
      userId: real.id,
      audience: "admin",
      source: "mcp",
      ok: true,
      durationMs: 5,
    });

    // Automations, hooks, guards.
    await db.insert(schema.automationRuns).values({
      id: ids.automationRun,
      recipe: "weekly-report",
      trigger: "schedule",
      status: "sent",
      summary: `Sent to ${person.email}`,
      channels: [
        {
          channel: "email",
          status: "sent",
          target: person.email,
          detail: `Delivered to ${person.email}`,
        },
      ],
      output: {
        published: [
          {
            pageId: "missing",
            slug: "launch",
            title: "Launch",
            kind: "page",
            url: "https://site.example/launch",
            by: { id: real.id, email: person.email, name: person.name },
            publishedAt: now.toISOString(),
            times: 1,
          },
        ],
        error: `Couldn't email ${person.email}`,
      },
      actorEmail: person.email,
    });
    const eventName = appEventNames[0];
    assert.ok(eventName);
    await db.insert(schema.appEvents).values({
      id: ids.appEvent,
      name: eventName,
      payload: {
        user: { id: real.id, name: person.name, email: person.email },
        note: person.words,
      },
    });
    await db.insert(schema.hookRuns).values({
      id: ids.hookRun,
      eventId: ids.appEvent,
      eventName,
      hook: "sweep",
      status: "failed",
      attempts: 1,
      lastError: `Couldn't reach ${person.email}`,
      finishedAt: now,
    });
    await db.insert(schema.hookAttempts).values({
      id: `${ids.hookRun}_1`,
      runId: ids.hookRun,
      attempt: 1,
      outcome: "failed",
      durationMs: 3,
      error: `Couldn't reach ${person.email}`,
      stack: `Error: ${person.email}`,
    });
    await db.insert(schema.guardRuns).values({
      id: ids.guardRun,
      guard: "beforeSignUp",
      outcome: "refused",
      message: `Refused ${person.email}`,
      input: { email: person.email, name: person.name },
      durationMs: 2,
    });

    // A page with their comment.
    const page = await ok<{ id: string }>(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Sweep",
        slug: `sweep-${tag}`,
      }),
      201,
    );
    created.pages.push(page.id);
    await db.insert(schema.pageCommentThreads).values({
      id: ids.thread,
      pageId: page.id,
      nodeId: null,
      x: 0.5,
      y: 0.5,
      pageX: 100,
      pageY: 100,
      breakpoint: "desktop",
      resolvedAt: now,
      resolvedBy: real.id,
    });
    await db.insert(schema.pageComments).values({
      id: ids.comment,
      threadId: ids.thread,
      authorId: real.id,
      body: `${person.words} <@${real.id}>`,
    });

    // A community post.
    const space = await ok<{ id: string }>(
      await call("POST", "/api/admin/community/spaces", admin.cookie, {
        name: "Sweep",
        slug: `sweep-${tag}`,
        type: "discussion",
        access: { signedIn: true },
      }),
      201,
    );
    created.spaces.push(space.id);
    const post = await ok<{ id: string }>(
      await call(
        "POST",
        `/api/community/spaces/sweep-${tag}/posts`,
        real.cookie,
        {
          title: `Hello from ${person.name}`,
          body: person.words,
          link: null,
          question: false,
        },
      ),
      201,
    );

    /* Every route a viewer can read ------------------------------------- */

    const handbook = await ok<unknown>(
      await call("GET", "/api/admin/handbook", admin.cookie),
    );
    const slug = /"slug":"([^"]+)"/.exec(JSON.stringify(handbook))?.[1];
    assert.ok(slug, "the handbook has a page");
    const month = now.toISOString().slice(0, 7);
    // Each path parameter, by the route's prefix where two mean different
    // things. A route with a parameter missing here fails the test, so a
    // new route is seeded before it's swept.
    const param = (path: string, name: string): string | undefined => {
      if (name === "pageId") return page.id;
      if (name === "postId")
        return path.startsWith("/api/community") ? post.id : "missing";
      const values: Record<string, string> = {
        formId: form.id,
        submissionId: ids.submission,
        fileId: ids.file,
        affiliateId: ids.affiliate,
        groupId: "default",
        month,
        downloadId: ids.download,
        enquiryId: ids.enquiry,
        recipe: "weekly-report",
        courseId: ids.course,
        importId: ids.courseImport,
        // A page's draft beside its live copy: the site's own words.
        side: "draft",
        eventId: ids.appEvent,
        runId: ids.hookRun,
        orderId: ids.order,
        endpointId: ids.endpoint,
        userId: real.id,
        organizationId: ids.sharedOrg,
        slug,
        // Nothing of a person's lives under these; they answer 404.
        id: "missing",
        answerId: "missing",
        language: "fr",
        experimentId: "missing",
        termId: "missing",
        versionId: "missing",
        productId: "missing",
        feedId: "missing",
        paywallId: "missing",
      };
      return values[name];
    };
    const reachable = (path: string) =>
      path.startsWith("/api/admin/") ||
      path.startsWith("/api/community") ||
      // A workspace's audit; its billing reads Stripe, which tests never call.
      /^\/api\/organizations\/:organizationId\/audit/.test(path);
    const paths = [
      ...new Set(
        app.routes
          .filter(
            (route) =>
              route.method === "GET" &&
              !route.path.includes("*") &&
              reachable(route.path),
          )
          .map((route) => route.path),
      ),
    ].sort();
    const statuses = new Map<number, number>();
    const answered = new Map<string, number>();
    const refused: string[] = [];
    for (const path of paths) {
      const url = path.replace(/:(\w+)/g, (_, name: string) => {
        const value = param(path, name);
        assert.ok(value, `The sweep has no value for :${name} in ${path}`);
        return encodeURIComponent(value);
      });
      const response = await call("GET", url, viewer.cookie);
      statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
      answered.set(path, response.status);
      if (response.status === 403) refused.push(path);
      sweep(`GET ${path} (${response.status})`, await response.text());
    }
    // And the same reads with a search for the person, which matches only
    // sample rows for a viewer.
    for (const path of [
      "/api/admin/users",
      "/api/admin/organisations",
      "/api/admin/subscriptions",
      "/api/admin/audit",
      "/api/admin/audience/subscribers",
      "/api/admin/audience/enquiries",
      `/api/admin/forms/${form.id}/submissions`,
      "/api/admin/affiliates/commissions",
      "/api/admin/store/orders",
      `/api/admin/courses/${ids.course}/students`,
      "/api/community/search",
      "/api/community/members",
    ])
      for (const q of ["quillfeather", person.email, "biscuit"]) {
        const response = await call(
          "GET",
          `${path}?q=${encodeURIComponent(q)}`,
          viewer.cookie,
        );
        sweep(`GET ${path}?q=${q} (${response.status})`, await response.text());
      }
    // The feedback form's answers and scores.
    for (const path of [
      `/api/admin/forms/${feedback.id}/submissions`,
      `/api/admin/forms/${feedback.id}/scores?days=7`,
      `/api/admin/forms/${feedback.id}/results`,
    ]) {
      const response = await call("GET", path, viewer.cookie);
      sweep(`GET ${path} (${response.status})`, await response.text());
    }
    // The shared demo login's signed-in devices: only the one in use.
    const devices = await ok<{ id: string }[]>(
      await call("GET", "/api/auth/list-sessions", viewer.cookie),
    );
    sweep("GET /api/auth/list-sessions", JSON.stringify(devices));
    assert.deepEqual(
      devices.map((device) => device.id),
      [viewerSession.id],
    );

    /* Every agent tool a viewer may use --------------------------------- */

    const { tools } = await ok<{ tools: AgentToolDescriptor[] }>(
      await call("GET", "/api/agent/tools", viewer.cookie),
    );
    assert.ok(tools.length > 20, "viewers have read-only tools");
    assert.ok(tools.every((tool) => tool.annotations.readOnlyHint));
    const toolValue = (name: string, schema: Record<string, unknown>) => {
      const named: Record<string, unknown> = {
        formId: form.id,
        affiliateId: ids.affiliate,
        course: ids.course,
        courseId: ids.course,
        runId: ids.hookRun,
        proposalId: ids.proposal,
        q: "quillfeather",
        query: "quillfeather",
        slug,
        page: "/",
        days: 30,
      };
      if (name in named) return named[name];
      if (Array.isArray(schema.enum)) return schema.enum[0];
      if (schema.type === "integer" || schema.type === "number")
        return typeof schema.minimum === "number" ? schema.minimum : 1;
      if (schema.type === "boolean") return false;
      if (schema.type === "array") return [];
      return "missing";
    };
    const toolOutcomes = new Map<string, number>();
    const unanswered: string[] = [];
    for (const tool of tools) {
      const input: Record<string, unknown> = {};
      const properties = (tool.inputSchema.properties ?? {}) as Record<
        string,
        Record<string, unknown>
      >;
      const required = (tool.inputSchema.required ?? []) as string[];
      for (const [name, schema] of Object.entries(properties))
        if (required.includes(name) || name === "formId" || name === "q")
          input[name] = toolValue(name, schema);
      const response = await call(
        "POST",
        `/api/agent/tools/${tool.name}`,
        viewer.cookie,
        { input },
      );
      const text = await response.text();
      const outcome = response.status;
      if (outcome !== 200) unanswered.push(`${tool.name} ${outcome}`);
      toolOutcomes.set(
        String(outcome),
        (toolOutcomes.get(String(outcome)) ?? 0) + 1,
      );
      sweep(`tool ${tool.name} (${outcome})`, text);
    }
    // MCP runs the same tools: one call through it.
    const mcp = await call("POST", "/api/mcp", viewer.cookie, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "list_form_submissions",
        arguments: { formId: form.id },
      },
    });
    sweep(`MCP list_form_submissions (${mcp.status})`, await mcp.text());

    t.diagnostic(
      `swept ${paths.length} GET routes (${[...statuses]
        .map(([status, count]) => `${count}×${status}`)
        .join(", ")}) and ${tools.length} agent tools (${[...toolOutcomes]
        .map(([status, count]) => `${count}×${status}`)
        .join(", ")})`,
    );
    t.diagnostic(`tools that didn't answer 200: ${unanswered.join(", ")}`);
    t.diagnostic(
      `routes that answered 400, 403 or 5xx: ${[...answered]
        .filter(
          ([, status]) => status === 400 || status === 403 || status >= 500,
        )
        .map(([path, status]) => `${path} ${status}`)
        .join(", ")}`,
    );
    assert.deepEqual(leaks, []);
    // The reads that hold the person all answered, so none was skipped.
    for (const path of [
      "/api/admin/users",
      "/api/admin/users/:userId",
      "/api/admin/organisations",
      "/api/admin/subscriptions",
      "/api/admin/audit",
      "/api/admin/audience/subscribers",
      "/api/admin/audience/downloads/:downloadId",
      "/api/admin/audience/enquiries",
      "/api/admin/audience/enquiries/:enquiryId",
      "/api/admin/forms/:formId/submissions",
      "/api/admin/forms/:formId/submissions/:submissionId",
      "/api/admin/affiliates/applications",
      "/api/admin/affiliates/:affiliateId",
      "/api/admin/affiliates/commissions",
      "/api/admin/affiliates/payouts",
      "/api/admin/affiliates/invites",
      "/api/admin/alerts",
      "/api/admin/webhooks/:endpointId/deliveries",
      "/api/admin/store/orders",
      "/api/admin/store/orders/:orderId",
      "/api/admin/store/meta",
      "/api/admin/courses/:courseId/students",
      "/api/admin/agent-tools/proposals",
      "/api/admin/agent-tools/calls",
      "/api/admin/automations/:recipe/runs",
      "/api/admin/developers/runs/:runId",
      "/api/admin/developers/hooks",
      "/api/admin/newsletter/suppressions",
      "/api/admin/pages/:pageId/comments",
      "/api/community/feed",
      "/api/community/posts/:postId",
      "/api/organizations/:organizationId/audit",
    ])
      assert.equal(answered.get(path), 200, `${path} answered the viewer`);

    /* What a viewer can't do, and what still reads ---------------------- */

    // Downloads and exports are refused: payout details, files, CSVs.
    for (const path of [
      `/api/admin/affiliates/${ids.affiliate}/payout-details`,
      `/api/admin/forms/${form.id}/files/${ids.file}`,
      `/api/admin/forms/${form.id}/submissions/export`,
      "/api/admin/audience/subscribers/export",
      "/api/admin/audience/enquiries/export",
      "/api/admin/affiliates/commissions/export",
      `/api/admin/affiliates/statements/${month}/export`,
      `/api/organizations/${ids.sharedOrg}/audit.csv`,
    ])
      assert.ok(
        refused.includes(
          path
            .replace(ids.affiliate, ":affiliateId")
            .replace(form.id, ":formId")
            .replace(ids.file, ":fileId")
            .replace(month, ":month")
            .replace(ids.sharedOrg, ":organizationId"),
        ) || (await call("GET", path, viewer.cookie)).status === 403,
        `${path} is refused`,
      );
    // A course import's dry run, which shows students' addresses, is an
    // admin's POST: refused (and masked by `studentLabel` regardless).
    const dryRun = await call(
      "POST",
      "/api/admin/course-imports/check",
      viewer.cookie,
      {
        platform: "teachable",
        kind: "students",
        courseId: ids.course,
        file: `Email,Name\n${person.imported},${person.name}\n`,
      },
    );
    assert.equal(dryRun.status, 403, await dryRun.clone().text());
    sweep("POST /api/admin/course-imports/check", await dryRun.text());
    // Opening an answer doesn't mark it read.
    const opened = await ok<{
      status: string;
      answers: Record<string, unknown>;
    }>(
      await call(
        "GET",
        `/api/admin/forms/${form.id}/submissions/${ids.submission}`,
        viewer.cookie,
      ),
    );
    assert.equal(opened.status, "new");
    const [stored] = await db
      .select({ status: schema.formSubmissions.status })
      .from(schema.formSubmissions)
      .where(eq(schema.formSubmissions.id, ids.submission));
    assert.equal(stored?.status, "new");
    // A webhook delivery keeps its event and status, not its payload.
    const deliveries = JSON.stringify(
      await ok(
        await call(
          "GET",
          `/api/admin/webhooks/${ids.endpoint}/deliveries`,
          viewer.cookie,
        ),
      ),
    );
    assert.ok(deliveries.includes(hiddenInDemo));
    assert.ok(deliveries.includes("payment.first"));
    assert.ok(deliveries.includes("500"));
    // The demo's own sample people read in full.
    const enquiries = JSON.stringify(
      await ok(
        await call("GET", "/api/admin/audience/enquiries", viewer.cookie),
      ),
    );
    assert.ok(enquiries.includes(`sam.sample.${tag}@sample.example`));
    assert.ok(enquiries.includes("Sam Sample"));
    assert.ok(enquiries.includes("j•••") || enquiries.includes("m•••@f•••"));

    /* An admin sees the person, so the seed above was really read ------- */

    for (const path of [
      `/api/admin/users/${real.id}`,
      "/api/admin/organisations",
      "/api/admin/audit",
      "/api/admin/audience/subscribers",
      `/api/admin/audience/downloads/${ids.download}`,
      "/api/admin/audience/enquiries",
      `/api/admin/forms/${form.id}/submissions`,
      `/api/admin/forms/${feedback.id}/scores?days=7`,
      "/api/admin/affiliates/applications",
      "/api/admin/affiliates/commissions",
      "/api/admin/affiliates/payouts",
      "/api/admin/affiliates/invites",
      `/api/admin/affiliates/${ids.affiliate}/payout-details`,
      "/api/admin/alerts",
      `/api/admin/webhooks/${ids.endpoint}/deliveries`,
      `/api/admin/store/orders/${ids.order}`,
      `/api/admin/courses/${ids.course}/students`,
      "/api/admin/agent-tools/proposals",
      // The viewer's own calls above pushed it down the full list.
      "/api/admin/agent-tools/calls?tool=get_form",
      "/api/admin/automations/weekly-report/runs",
      `/api/admin/developers/runs/${ids.hookRun}`,
      "/api/admin/developers/hooks",
      "/api/admin/newsletter/suppressions",
      `/api/admin/pages/${page.id}/comments`,
      `/api/community/posts/${post.id}`,
      `/api/organizations/${ids.sharedOrg}/audit`,
    ]) {
      // A workspace's audit is its members': the person owns it.
      const response = await call(
        "GET",
        path,
        path.startsWith("/api/organizations/") ? real.cookie : admin.cookie,
      );
      const text = await response.text();
      assert.equal(response.status, 200, `${path}: ${text}`);
      assert.ok(found(text).length > 0, `an admin sees the person at ${path}`);
    }
    const students = await call(
      "GET",
      `/api/admin/courses/${ids.course}/students`,
      admin.cookie,
    );
    assert.ok(
      (await students.text()).includes(person.imported),
      "an admin sees the imported student's address",
    );
  } finally {
    const by = <T>(rows: T[]) => rows;
    await db
      .delete(schema.formSubmissions)
      .where(inArray(schema.formSubmissions.formId, by(created.forms)))
      .catch(() => {});
    if (created.forms.length)
      await db
        .delete(schema.forms)
        .where(inArray(schema.forms.id, created.forms))
        .catch(() => {});
    await db
      .delete(schema.formFiles)
      .where(eq(schema.formFiles.id, ids.file))
      .catch(() => {});
    if (created.pages.length)
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.id, created.pages))
        .catch(() => {});
    if (created.spaces.length)
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, created.spaces))
        .catch(() => {});
    await db
      .delete(schema.storeOrders)
      .where(eq(schema.storeOrders.id, ids.order))
      .catch(() => {});
    await db
      .delete(schema.metaEvents)
      .where(eq(schema.metaEvents.id, ids.metaEvent))
      .catch(() => {});
    await db
      .delete(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.id, ids.commission))
      .catch(() => {});
    await db
      .delete(schema.affiliatePayouts)
      .where(eq(schema.affiliatePayouts.id, ids.payout))
      .catch(() => {});
    await db
      .delete(schema.affiliateInvites)
      .where(eq(schema.affiliateInvites.id, ids.invite))
      .catch(() => {});
    await db
      .delete(schema.affiliates)
      .where(eq(schema.affiliates.id, ids.affiliate))
      .catch(() => {});
    await db
      .delete(schema.alertDeliveries)
      .where(eq(schema.alertDeliveries.id, ids.alert))
      .catch(() => {});
    await db
      .delete(schema.webhookEndpoints)
      .where(eq(schema.webhookEndpoints.id, ids.endpoint))
      .catch(() => {});
    await db
      .delete(schema.webhookEvents)
      .where(eq(schema.webhookEvents.id, ids.webhookEvent))
      .catch(() => {});
    await db
      .delete(schema.courseImports)
      .where(eq(schema.courseImports.id, ids.courseImport))
      .catch(() => {});
    await db
      .delete(schema.courses)
      .where(eq(schema.courses.id, ids.course))
      .catch(() => {});
    await db
      .delete(schema.auditLog)
      .where(eq(schema.auditLog.id, ids.audit))
      .catch(() => {});
    await db
      .delete(schema.agentToolProposals)
      .where(eq(schema.agentToolProposals.id, ids.proposal))
      .catch(() => {});
    await db
      .delete(schema.agentToolCalls)
      .where(eq(schema.agentToolCalls.id, ids.toolCall))
      .catch(() => {});
    await db
      .delete(schema.automationRuns)
      .where(eq(schema.automationRuns.id, ids.automationRun))
      .catch(() => {});
    await db
      .delete(schema.appEvents)
      .where(eq(schema.appEvents.id, ids.appEvent))
      .catch(() => {});
    await db
      .delete(schema.guardRuns)
      .where(eq(schema.guardRuns.id, ids.guardRun))
      .catch(() => {});
    await db
      .delete(schema.downloads)
      .where(eq(schema.downloads.id, ids.download))
      .catch(() => {});
    await db
      .delete(schema.subscribers)
      .where(
        inArray(schema.subscribers.id, [
          ids.subscriber,
          `${ids.subscriber}_paywall`,
        ]),
      )
      .catch(() => {});
    await db
      .delete(schema.newsletterSuppressions)
      .where(eq(schema.newsletterSuppressions.email, person.email))
      .catch(() => {});
    await db
      .delete(schema.enquiries)
      .where(inArray(schema.enquiries.id, [ids.enquiry, ids.sampleEnquiry]))
      .catch(() => {});
    await db
      .delete(schema.subscriptions)
      .where(inArray(schema.subscriptions.organizationId, created.orgs))
      .catch(() => {});
    if (created.orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, created.orgs))
        .catch(() => {});
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
