/*
 * The shared demo login never shows a real person (PRD 114). One
 * real-looking person goes into every table that holds people, then a
 * read-only account calls every admin GET route the app has (read from
 * `app.routes`, so a new route is swept the day it's added), the community
 * and workspace reads it can reach, Better Auth's own reads, and every
 * agent tool it may use. None may answer with the person's email, name
 * (first name included), phone, address, IP address, browser, payout
 * details, invite token or anything they wrote. Much of it goes in through
 * the app's own routes (a ban, a suppression, a token, their workspace, a
 * reply, an upload), so what the real writers store is swept too. An admin
 * reading the same routes sees the person, so the seed is really read.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type AgentToolDescriptor,
  appEventNames,
  csvExports,
  type FormDetail,
  type FormSubmitResult,
  formFields,
  reactionKeys,
  showcaseForms,
} from "@repo/contracts";
import { createDatabase, desc, eq, inArray, or, schema } from "@repo/db";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { modernVersion } from "../../src/modules/agent-tools/mcp.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { generateLicenseKey } from "../../src/modules/licenses/service.js";
import { createMcpAnalytics } from "../../src/modules/mcp-analytics/index.js";

test("the read-only demo login never shows a real person", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 600_000,
}, async (t) => {
  const mediaDir = await mkdtemp(join(tmpdir(), "demo-privacy-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: mediaDir,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  // MCP analytics of its own, to wait for the calls it writes.
  const mcpAnalytics = createMcpAnalytics(db, {
    secret: env.BETTER_AUTH_SECRET,
    settingsTtlMs: 0,
  });
  // createApp's optional services in order, ending with MCP analytics.
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    mcpAnalytics,
  );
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
  const licenseKey = generateLicenseKey();
  const needles: [string, string][] = [
    ["email", person.email],
    ["name", person.name],
    ["first name", "Margot"],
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
    // The license key they bought (PRD 150): a viewer reads its last
    // group only.
    ["license key", licenseKey.slice(0, 17)],
    // The host's private calendar address (PRD 153, part B): no one
    // reads it back, a viewer not even its host.
    ["calendar address", `calsecret${tag}`],
    ["calendar host", `cal-${tag}.example.test`],
  ];
  const leaks: string[] = [];
  // Their number however it's written: "07700 900 461", "+44-7700-900461".
  const phoneDigits = "7700900461";
  const found = (text: string) => {
    const lower = text.toLowerCase();
    return [
      ...needles
        .filter(([, needle]) => lower.includes(needle.toLowerCase()))
        .map(([label]) => label),
      ...(text.replace(/\D/g, "").includes(phoneDigits)
        ? ["phone digits"]
        : []),
    ];
  };
  const sweep = (where: string, text: string) => {
    const hits = found(text);
    if (!hits.length) return;
    // Where the first one is, to see what leaked it.
    const lower = text.toLowerCase();
    const at = Math.min(
      ...[
        ...needles.map(([, needle]) => lower.indexOf(needle.toLowerCase())),
        text.search(/7\D{0,3}7\D{0,3}0\D{0,3}0\D{0,3}9/),
      ].filter((index) => index >= 0),
      text.length,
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
    media: [] as string[],
    components: [] as string[],
    proposals: [] as string[],
    boards: [] as string[],
    tasks: [] as string[],
    conversations: [] as string[],
    events: [] as string[],
  };
  // The note tools' settings before the sweep sets them to approval.
  const noteWriters = ["reply_to_annotation", "mark_annotation_fixed"];
  let noteWriterSettings:
    | (typeof schema.agentToolSettings.$inferSelect)[]
    | null = null;

  // JSON, or a file's bytes with its own headers.
  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const bytes = body instanceof Uint8Array;
    return app.request(path, {
      method,
      headers: {
        ...(bytes ? {} : { "content-type": "application/json" }),
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : {
            body: bytes
              ? (body as Uint8Array<ArrayBuffer>)
              : JSON.stringify(body),
          }),
    });
  }
  // A write through the app's own route, which must go through.
  async function wrote<T>(response: Response): Promise<T> {
    assert.ok(
      response.ok,
      `${response.status} ${await response.clone().text()}`,
    );
    return response.json() as Promise<T>;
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
    return { cookie, id: result.user.id as string, email };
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
    affiliateLink: `al_${tag}`,
    commission: `commission_${tag}`,
    payout: `payout_${tag}`,
    invite: `invite_${tag}`,
    alert: `alert_${tag}`,
    endpoint: `wh_${tag}`,
    link: `link_${tag}`,
    webhookEvent: `whevt_${tag}`,
    delivery: `whd_${tag}`,
    order: `order_${tag}`,
    // A license key from their order (PRD 150), and the device it's on.
    license: `license_${tag}`,
    // A session they booked (PRD 153), and its type.
    bookingType: `booking_type_${tag}`,
    booking: `booking_${tag}`,
    // A package of sessions they bought (part B2), and what they have left.
    bookingPackage: `booking_package_${tag}`,
    bookingCredit: `booking_credit_${tag}`,
    activation: `activation_${tag}`,
    course: `course_${tag}`,
    enrolment: `enrol_${tag}`,
    importedEnrolment: `enrol_import_${tag}`,
    courseImport: `import_${tag}`,
    audit: `audit_${tag}`,
    sampleAudit: `sample_audit_sweep_${tag}`,
    proposal: `proposal_${tag}`,
    toolCall: `call_${tag}`,
    sampleToolCall: `sample_mcp_sweep_${tag}`,
    automationRun: `autorun_${tag}`,
    flow: `flow_${tag}`,
    flowRun: `flowrun_${tag}`,
    agentJob: `agentjob_${tag}`,
    agentJobDone: `agentjob_done_${tag}`,
    agentJobSchedule: `agentsched_${tag}`,
    appEvent: `appevt_${tag}`,
    hookRun: `hookrun_${tag}`,
    guardRun: `guard_${tag}`,
    metaEvent: `meta_${tag}`,
    thread: `thread_${tag}`,
    comment: `comment_${tag}`,
    emailThread: `ethread_${tag}`,
    emailComment: `ecomment_${tag}`,
    emailVersion: `eversion_${tag}`,
    viewerSession: `session_${tag}`,
  };
  // The address they gave a showcase's launch checklist (PRD 106).
  const checklistEmail = `margot.quillfeather.${tag}+checklist@fernmail.example`;
  // Her affiliate code and a link of hers, approved for a moment: both
  // carry her name (PRD 148 part C2).
  const herAffiliateCode = `quillfeather-${tag}`;
  const herAffiliateLink = `margot-${tag}`;
  const herCoupon = `QUILLFEATHER${tag}`.toUpperCase().slice(0, 40);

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

    /* Through the app's own writers -------------------------------------- */

    // What real routes store, for the audit log above all: their workspace,
    // named the way onboarding names one, and renamed; a personal token
    // named after their laptop; an admin's suppression with a note, and a
    // ban with a reason; and a member removed by their address.
    // Its metadata is theirs to fill: words that pass for codes and ids.
    const team = await wrote<{ id: string }>(
      await call("POST", "/api/auth/organization/create", real.cookie, {
        name: "Margot's team",
        slug: `margots-team-${tag}`,
        metadata: {
          reason: "margot",
          status: person.name,
          source: `margot.quillfeather.${tag}`,
          referrerId: `${person.name} 07700 900461`,
        },
      }),
    );
    created.orgs.push(team.id);
    // And one whose keys are theirs too: a name, an address and a number
    // as keys, numbers under keys a contact is kept by, and a name with
    // digits where an id goes. Better Auth keeps what it doesn't take, so
    // the audit's summary of the body has all of it.
    const crafted = await wrote<{ id: string }>(
      await call("POST", "/api/auth/organization/create", real.cookie, {
        name: "Margot's second team",
        slug: `margots-second-${tag}`,
        metadata: {
          [`${person.name} 07700 900461`]: true,
          [person.email]: 1,
          whatsapp: 447700900461,
          referrerId: "MargotQuillfeather1984",
          ownerId: "margot-quillfeather-fernmail-example",
          kind: "New",
        },
        [person.name]: true,
        [person.email]: 1,
        whatsapp: 447700900461,
        contactNumber: 7700900461,
        amount: 447700900461,
        // Better Auth drops a `userId`, but keeps these.
        pageId: "MargotQuillfeather1984",
        ids: ["margot-quillfeather-fernmail-example"],
        formId: "sample_margot_quillfeather",
        nested: { [person.name]: { "07700 900461": false } },
      }),
    );
    created.orgs.push(crafted.id);
    await wrote(
      await call("POST", "/api/auth/organization/update", real.cookie, {
        organizationId: team.id,
        data: { name: `${person.name}'s studio` },
      }),
    );
    await wrote(
      await call("POST", "/api/auth/api-key/create", real.cookie, {
        name: `${person.name} laptop`,
      }),
    );
    await wrote(
      await call("POST", "/api/admin/newsletter/suppressions", admin.cookie, {
        email: person.email,
        detail: `${person.words}, phoned 07700 900 461`,
      }),
    );
    await wrote(
      await call("POST", "/api/auth/admin/ban-user", admin.cookie, {
        userId: real.id,
        banReason: `Abusive emails, ${person.words}`,
      }),
    );
    await wrote(
      await call("POST", "/api/auth/admin/unban-user", admin.cookie, {
        userId: real.id,
      }),
    );
    // An impersonation whose reason is one word: their first name.
    await wrote(
      await call("POST", "/api/auth/admin/impersonate-user", admin.cookie, {
        userId: real.id,
        reason: "margot",
      }),
    );
    // A ban signs them out everywhere: back in.
    const back = await auth.api.signInEmail({
      body: { email: person.email, password: "correct-horse-battery-staple" },
      asResponse: true,
    });
    assert.equal(back.status, 200, await back.clone().text());
    const backCookie = back.headers.get("set-cookie")?.split(";")[0];
    assert.ok(backCookie);
    real.cookie = backCookie;
    const removal = await wrote<{ id: string }>(
      await call("POST", "/api/auth/organization/create", admin.cookie, {
        name: `Sweep removal ${tag}`,
        slug: `sweep-removal-${tag}`,
      }),
    );
    created.orgs.push(removal.id);
    await db.insert(schema.member).values({
      id: `member_${tag}_removed`,
      organizationId: removal.id,
      userId: real.id,
      role: "member",
      createdAt: now,
    });
    await wrote(
      await call("POST", "/api/auth/organization/remove-member", admin.cookie, {
        memberIdOrEmail: person.email,
        organizationId: removal.id,
      }),
    );
    // Their workspace invites the shared demo address (verified, so it can
    // list what it was sent).
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, viewer.id));
    const toDemo = await wrote<{ id: string }>(
      await call("POST", "/api/auth/organization/invite-member", real.cookie, {
        email: viewer.email,
        role: "member",
        organizationId: team.id,
      }),
    );
    // Their face.
    await db
      .update(schema.user)
      .set({ image: `https://images.example/margot-face-${tag}.jpg` })
      .where(eq(schema.user.id, real.id));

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
        // Named for them, with a note, so every answer that shows the
        // workspace is checked too.
        id: ids.sharedOrg,
        name: `Margot's team ${tag}`,
        slug: `margots-team-shared-${tag}`,
        metadata: JSON.stringify({ note: person.words }),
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

    // The site template's showcase forms (PRD 106), as Install site template
    // adds them but each under a name of its own, sent by the person through
    // the public route: signed in, from their own address and browser, with
    // their address and ad click in the page, referrer and campaign. Any
    // typed answer is their words. The launch checklist keeps the address
    // it asks for and emails its download, to a new subscriber made by the
    // audience's own writer; the other three keep only their choices, and
    // none keeps anything about who sent it.
    const showcases: {
      id: string;
      slug: string;
      asksEmail: boolean;
      answer: string;
    }[] = [];
    for (const showcase of showcaseForms) {
      const made = await ok<FormDetail>(
        await call("POST", "/api/admin/forms", admin.cookie, {
          name: `Sweep ${showcase.name} ${tag}`,
        }),
        201,
      );
      created.forms.push(made.id);
      await wrote(
        await call("PATCH", `/api/admin/forms/${made.id}`, admin.cookie, {
          draft: showcase.definition,
        }),
      );
      for (const config of showcase.destinations)
        await ok(
          await call(
            "POST",
            `/api/admin/forms/${made.id}/destinations`,
            admin.cookie,
            {
              config:
                config.kind === "download"
                  ? { ...config, slug: `checklist-${tag}` }
                  : config,
            },
          ),
          201,
        );
      await wrote(
        await call(
          "POST",
          `/api/admin/forms/${made.id}/publish`,
          admin.cookie,
          {},
        ),
      );
      const fields = formFields(showcase.definition);
      const shown: Record<string, unknown> = {};
      for (const field of fields) {
        const options = field.options ?? [];
        shown[field.key] =
          field.type === "email"
            ? checklistEmail
            : field.type === "select" || field.type === "radio"
              ? options[0]?.value
              : field.type === "checkboxes"
                ? options.slice(0, 1).map((option) => option.value)
                : field.type === "checkbox"
                  ? true
                  : field.type === "rating" || field.type === "number"
                    ? (field.min ?? 1)
                    : person.words;
      }
      const sent = await ok<FormSubmitResult>(
        await call(
          "POST",
          `/api/forms/${made.slug}/submissions`,
          real.cookie,
          {
            elapsedMs: 6000,
            nickname: "",
            page: `/features?from=${encodeURIComponent(person.email)}`,
            title: "Features",
            referrer: `https://mail.example/?to=${person.email}`,
            utm: { source: "newsletter", campaign: person.email },
            clickIds: { gclid: person.click },
            locale: "en-GB",
            answers: shown,
          },
          { [CLIENT_IP_HEADER]: person.ip, "user-agent": person.ua },
        ),
      );
      assert.ok(sent.ok && sent.id, `${showcase.name} took the answer`);
      showcases.push({
        id: made.id,
        slug: made.slug,
        asksEmail: fields.some((field) => field.type === "email"),
        answer: sent.id,
      });
    }
    // What each kept: the page without its query, and nothing of who sent
    // it, the address it asks for aside.
    for (const showcase of showcases) {
      const [kept] = await db
        .select()
        .from(schema.formSubmissions)
        .where(eq(schema.formSubmissions.id, showcase.answer));
      assert.ok(kept);
      assert.equal(kept.userId, null);
      assert.equal(kept.visitorId, null);
      assert.equal(kept.email, showcase.asksEmail ? checklistEmail : null);
      const context = kept.context as Record<string, unknown>;
      assert.equal(context.page, "/features");
      for (const key of [
        "referrer",
        "locale",
        "device",
        "country",
        "userId",
        "userEmail",
        "firstTouch",
      ])
        assert.equal(context[key], null, `${showcase.slug} kept ${key}`);
      assert.deepEqual(context.utm, {});
      assert.deepEqual(context.clickIds, {});
    }
    // The launch checklist's download, sent by its own step.
    const checklist = showcases.find((showcase) => showcase.asksEmail);
    assert.ok(checklist, "a showcase asks for an address");
    let checklistRequest:
      | typeof schema.downloadRequests.$inferSelect
      | undefined;
    for (let tries = 0; !checklistRequest && tries < 200; tries++) {
      [checklistRequest] = await db
        .select()
        .from(schema.downloadRequests)
        .where(eq(schema.downloadRequests.downloadId, ids.download))
        .then((rows) =>
          rows.filter((row) => row.source === `form:${checklist.slug}`),
        );
      if (!checklistRequest)
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(checklistRequest, "the launch checklist's step sent it");
    const [checklistSubscriber] = await db
      .select()
      .from(schema.subscribers)
      .where(eq(schema.subscribers.id, checklistRequest.subscriberId));
    assert.equal(checklistSubscriber?.email, checklistEmail);
    assert.equal(checklistSubscriber?.firstPage, "/features");
    assert.equal(checklistSubscriber?.referrer, null);
    assert.equal(checklistSubscriber?.utmCampaign, null);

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

    // A short link they made and pointed elsewhere, with a swap they set,
    // made with the course's Share button.
    await db.insert(schema.shortLinks).values({
      id: ids.link,
      key: `privacy-${tag}`.toLowerCase(),
      destination: "/pricing",
      createdBy: real.id,
      subjectKind: "course",
      subjectId: ids.course,
    });
    await db.insert(schema.shortLinkChanges).values([
      {
        id: `${ids.link}_1`,
        linkId: ids.link,
        toDestination: "/",
        source: "created",
        changedBy: real.id,
      },
      {
        id: `${ids.link}_2`,
        linkId: ids.link,
        fromDestination: "/",
        toDestination: "/pricing",
        source: "edit",
        changedBy: real.id,
      },
    ]);
    await db.insert(schema.shortLinkSwaps).values({
      id: `${ids.link}_swap`,
      linkId: ids.link,
      at: new Date(Date.now() + 86_400_000),
      toDestination: "/",
      createdBy: real.id,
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
      // Their business, for the invoice (PRD 147, part C3).
      buyerCompany: "Quillfeather Bindery Ltd",
      buyerTaxId: { type: "gb_vat", value: "GB900461123" },
      billingAddress: {
        line1: person.street,
        line2: null,
        city: "Bramblecombe",
        state: null,
        postalCode: "BR4 9QF",
        country: "GB",
      },
    });
    // The invoice it was issued, with them on it.
    await db.insert(schema.storeInvoices).values({
      orderId: ids.order,
      number: 900_000 + Math.floor(Math.random() * 99_999),
      sellerName: "Sweep Shop",
      sellerAddress: "",
      sellerTaxNumber: "",
      note: "",
      buyerName: person.name,
      buyerEmail: person.email,
      buyerCompany: "Quillfeather Bindery Ltd",
      buyerTaxId: "GB900461123",
      buyerAddress: `${person.street}\nBramblecombe\nBR4 9QF`,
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
    // The license key their order issued (PRD 150), on a device their app
    // named after them.
    await db.insert(schema.licenseKeys).values({
      id: ids.license,
      key: licenseKey,
      productTitle: `Sweep app ${tag}`,
      orderId: ids.order,
      activationLimit: 2,
    });
    await db.insert(schema.licenseActivations).values({
      id: ids.activation,
      licenseId: ids.license,
      name: `${person.name}'s MacBook`,
    });
    // A session they booked (PRD 153), with a note about their dog.
    await db.insert(schema.bookingTypes).values({
      id: ids.bookingType,
      slug: `sweep-${tag}`,
      title: `Sweep session ${tag}`,
      minutes: 30,
    });
    const bookedAt = new Date(
      Date.now() +
        40 * 86_400_000 +
        Math.floor(Math.random() * 10_000) * 60_000,
    );
    await db.insert(schema.bookings).values({
      id: ids.booking,
      typeId: ids.bookingType,
      title: `Sweep session ${tag}`,
      minutes: 30,
      startsAt: bookedAt,
      endsAt: new Date(bookedAt.getTime() + 30 * 60_000),
      status: "confirmed",
      name: person.name,
      email: person.email,
      timeZone: "Europe/London",
      note: person.words,
      userId: real.id,
    });
    // A package of that session they bought (part B2): its buyers list
    // names them.
    await db.insert(schema.bookingPackages).values({
      id: ids.bookingPackage,
      typeId: ids.bookingType,
      title: `Sweep package ${tag}`,
      sessions: 5,
      price: 50000,
    });
    await db.insert(schema.bookingCredits).values({
      id: ids.bookingCredit,
      packageId: ids.bookingPackage,
      typeId: ids.bookingType,
      title: `Sweep package ${tag}`,
      userId: real.id,
      orderId: ids.order,
      status: "active",
      sessions: 5,
      used: 1,
      paidAt: new Date(),
    });
    // The host's calendar, its address a secret.
    await db.delete(schema.bookingCalendar);
    await db.insert(schema.bookingCalendar).values({
      id: "default",
      url: `https://cal-${tag}.example.test/ical/calsecret${tag}/basic.ics`,
      busy: [
        {
          startsAt: bookedAt.toISOString(),
          endsAt: new Date(bookedAt.getTime() + 30 * 60_000).toISOString(),
        },
      ],
      syncedAt: new Date(),
      triedAt: new Date(),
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
    // And the demo's own tour of it, as the seed writes one: an invitation
    // to a sample person, with no target id. It reads whole.
    await db.insert(schema.auditLog).values({
      id: ids.sampleAudit,
      createdAt: now,
      actorId: `sample_user_priya_${tag}`,
      actorEmail: `priya.${tag}@northwind.example`,
      action: "organization.member_invited",
      targetType: "invitation",
      targetLabel: `lena.${tag}@northwind.example`,
      details: { role: "member", email: `lena.${tag}@northwind.example` },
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
    // An automation for people they went through, and the step that
    // emailed them.
    await db.insert(schema.automationFlows).values({
      id: ids.flow,
      name: "Sweep welcome",
      status: "on",
      trigger: { type: "signed_up" },
      steps: [
        {
          id: "hello",
          type: "email",
          subject: "Hello",
          preheader: "",
          body: "Hi {{first_name}}",
        },
      ],
      enabledAt: now,
    });
    await db.insert(schema.automationFlowRuns).values({
      id: ids.flowRun,
      flowId: ids.flow,
      email: person.email.toLowerCase(),
      userId: real.id,
      name: person.name,
      entryKey: "once",
      status: "left",
      stepId: "hello",
      reason: `${person.email} asked for no more emails`,
      finishedAt: now,
    });
    await db.insert(schema.automationFlowSteps).values({
      id: `${ids.flowRun}_hello`,
      runId: ids.flowRun,
      flowId: ids.flow,
      stepId: "hello",
      outcome: "failed",
      detail: `Couldn't email ${person.email}`,
      email: person.email.toLowerCase(),
      tries: 3,
    });
    // Jobs for their agent (PRD 152) about them: one waiting, which the
    // list tool shows, and one they finished, with what they wrote.
    await db.insert(schema.agentJobs).values([
      {
        id: ids.agentJob,
        source: "automation",
        title: "Sweep welcome",
        flowId: ids.flow,
        stepRowId: `${ids.flowRun}_hello`,
        stepId: "hello",
        instructions: `Write to ${person.email} about the plan`,
        personEmail: person.email.toLowerCase(),
        personName: person.name,
        userId: real.id,
        context: { note: person.words },
        dueAt: now,
      },
      {
        id: ids.agentJobDone,
        source: "automation",
        title: "Sweep welcome",
        flowId: ids.flow,
        stepId: "hello",
        instructions: "Draft a welcome post",
        personEmail: person.email.toLowerCase(),
        personName: person.name,
        userId: real.id,
        status: "done",
        dueAt: now,
        claims: 1,
        claimedBy: real.id,
        claimedAt: now,
        finishedAt: now,
        summary: `Drafted it for ${person.name}: ${person.words}`,
      },
    ]);
    // A schedule whose instructions name them: masked as its jobs are.
    await db.insert(schema.agentJobSchedules).values({
      id: ids.agentJobSchedule,
      name: "Sweep check-in",
      instructions: `Check in with ${person.email} each Monday`,
      cadence: "weekly",
      weekday: 1,
      hour: 9,
      enabled: false,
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
    // The same on an account email in the editor (PRD 146, part C): their
    // comment on it, and a version they saved.
    const sweptEmail = "account:resetPassword";
    await db.insert(schema.pageCommentThreads).values({
      id: ids.emailThread,
      email: sweptEmail,
      nodeId: null,
      x: 0.5,
      y: 0.5,
      pageX: 100,
      pageY: 100,
      breakpoint: "desktop",
    });
    await db.insert(schema.pageComments).values({
      id: ids.emailComment,
      threadId: ids.emailThread,
      authorId: real.id,
      body: `${person.words} <@${real.id}>`,
    });
    const [lastEmailVersion] = await db
      .select({ number: schema.emailVersions.number })
      .from(schema.emailVersions)
      .where(eq(schema.emailVersions.email, sweptEmail))
      .orderBy(desc(schema.emailVersions.number))
      .limit(1);
    await db.insert(schema.emailVersions).values({
      id: ids.emailVersion,
      email: sweptEmail,
      number: (lastEmailVersion?.number ?? 0) + 1,
      event: "saved",
      snapshot: {},
      changes: { added: 0, changed: 1, removed: 0, moved: 0, fields: [] },
      authorId: real.id,
    });

    // A reusable component (PRD 78) they last edited and published, open in
    // their editor. Components are admin-only, so the admin makes it and
    // the person's name goes on it as if they had.
    const layer = (
      resolvedName: string,
      props: Record<string, unknown>,
      parent: string | null,
      nodes: string[] = [],
    ) => ({
      type: { resolvedName },
      isCanvas: nodes.length > 0 || resolvedName === "Page",
      props,
      displayName: resolvedName,
      custom: {},
      hidden: false,
      nodes,
      linkedNodes: {},
      parent,
    });
    const component = await ok<{ id: string }>(
      await call("POST", "/api/admin/components", admin.cookie, {
        name: `Sweep ${tag}`,
        tree: {
          ROOT: layer("Page", {}, null, ["card"]),
          card: layer("Stack", {}, "ROOT", ["title"]),
          title: layer("Text", { text: "Sweep", tag: "h3" }, "card"),
        },
      }),
      201,
    );
    created.components.push(component.id);
    await ok(
      await call(
        "POST",
        `/api/admin/components/${component.id}/publish`,
        admin.cookie,
      ),
    );
    await db
      .update(schema.siteComponents)
      .set({ createdBy: real.id, updatedBy: real.id, publishedBy: real.id })
      .where(eq(schema.siteComponents.id, component.id));
    await db
      .update(schema.siteComponentVersions)
      .set({ publishedBy: real.id })
      .where(eq(schema.siteComponentVersions.componentId, component.id));
    const [componentVersion] = await db
      .select({ id: schema.siteComponentVersions.id })
      .from(schema.siteComponentVersions)
      .where(eq(schema.siteComponentVersions.componentId, component.id));
    assert.ok(componentVersion);
    // Presence is a minute's heartbeat: dated ahead, so it's still fresh
    // when the reads below get to it.
    const beat = new Date(Date.now() + 10 * 60_000);
    await db.insert(schema.siteComponentPresence).values({
      componentId: component.id,
      userId: real.id,
      tab: "sweep",
      seenAt: beat,
      editingAt: beat,
    });
    // And the page, open in their editor too.
    await db.insert(schema.pagePresence).values({
      pageId: page.id,
      userId: real.id,
      tab: "sweep",
      seenAt: beat,
      editingAt: beat,
    });
    // An admin's comment on the page in their words, through the route, so
    // the audit log has what it said.
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/comments`, admin.cookie, {
        body: `${person.words}, says ${person.name}`,
        anchor: {
          nodeId: null,
          x: 0.5,
          y: 0.5,
          pageX: 10,
          pageY: 10,
          breakpoint: "desktop",
        },
      }),
      201,
    );

    // A note on the component (PRD 111) in their words, mentioning the demo
    // account, with a reply naming them; sent to the agent (Fix with agent
    // makes a task from its words), then resolved. An admin writes through
    // the routes, so the audit log has it, and the note goes on them.
    const designTarget = `component:${component.id}`;
    const note = await ok<{ id: string; comments: { id: string }[] }>(
      await call("POST", "/api/admin/design/annotations", admin.cookie, {
        component: designTarget,
        pin: {
          state: null,
          width: 390,
          theme: "light",
          element: { name: "Heading", path: "0.0" },
          x: 0.5,
          y: 0.5,
          frameX: 10,
          frameY: 10,
          view: "workshop",
        },
        body: `${person.words} <@${viewer.id}> <@${real.id}>`,
      }),
      201,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/design/annotations/${note.id}/replies`,
        admin.cookie,
        { body: `Ask ${person.name} on 07700 900461` },
      ),
      201,
    );
    const fixed = await ok<{
      annotations: { task: { id: string } | null }[];
    }>(
      await call("POST", "/api/admin/design/annotations/fix", admin.cookie, {
        ids: [note.id],
      }),
    );
    const fixTaskId = fixed.annotations[0]?.task?.id;
    assert.ok(fixTaskId, "Fix with agent made a task");
    // The agent's word on that task quotes the note, as on its files.
    await db
      .update(schema.designTasks)
      .set({
        note: `Done what ${person.name} asked: ${person.words}`,
        files: [
          {
            path: "packages/ui/src/heading.variants/calm.tsx",
            name: "Calm",
            note: `As ${person.name} said, ${person.words}`,
          },
        ],
      })
      .where(eq(schema.designTasks.id, fixTaskId));
    // The agent's calls on the note, waiting for an admin (PRD 51): a
    // reply and a "fixed", each once approved (the proposal keeps what the
    // tool returned: the note and its replies) and once waiting (what the
    // agent would post), all in their words.
    noteWriterSettings = await db
      .select()
      .from(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, noteWriters));
    for (const tool of noteWriters)
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${tool}`, admin.cookie, {
          mode: "approval",
        }),
      );
    const propose = async (tool: string, input: object) => {
      const queued = await ok<{ result: { proposalId: string } }>(
        await call("POST", `/api/agent/tools/${tool}`, admin.cookie, { input }),
      );
      created.proposals.push(queued.result.proposalId);
      return queued.result.proposalId;
    };
    const proposed = {
      reply: await propose("reply_to_annotation", {
        annotationId: note.id,
        text: `${person.words}, from ${person.name}`,
      }),
      replyWaiting: await propose("reply_to_annotation", {
        annotationId: note.id,
        text: `Ask ${person.name}: ${person.words}`,
      }),
      fixed: await propose("mark_annotation_fixed", {
        annotationId: note.id,
        note: `${person.words}, sorted`,
      }),
      fixedWaiting: await propose("mark_annotation_fixed", {
        annotationId: note.id,
        note: `Told ${person.name}`,
      }),
    };
    for (const id of [proposed.reply, proposed.fixed])
      assert.equal(
        (
          await ok<{ status: string }>(
            await call(
              "POST",
              `/api/admin/agent-tools/proposals/${id}/approve`,
              admin.cookie,
            ),
          )
        ).status,
        "approved",
      );
    await ok(
      await call(
        "POST",
        `/api/admin/design/annotations/${note.id}/resolve`,
        admin.cookie,
      ),
    );
    await db
      .update(schema.pageComments)
      .set({ authorId: real.id })
      .where(eq(schema.pageComments.threadId, note.id));
    await db
      .update(schema.pageCommentThreads)
      .set({ resolvedBy: real.id })
      .where(eq(schema.pageCommentThreads.id, note.id));
    // And a design task (PRD 109) they asked for, whose words are the
    // design work and read whole.
    const askForm = new FormData();
    askForm.set(
      "task",
      JSON.stringify({
        target: designTarget,
        preset: "polish",
        text: "Calmer spacing on the card",
        view: { widths: [390], state: null, states: [], theme: "light" },
        screenshots: [],
      }),
    );
    const designTask = await ok<{ id: string }>(
      await app.request("/api/admin/design/tasks", {
        method: "POST",
        headers: { origin: env.APP_ORIGIN, cookie: admin.cookie },
        body: askForm,
      }),
      201,
    );
    await db
      .update(schema.designTasks)
      .set({ createdBy: real.id })
      .where(eq(schema.designTasks.target, designTarget));
    // A review board (PRD 112) they submitted with the note and the task,
    // and asked for changes on in their words. Its title and brief are the
    // design work and read whole.
    const boardId = randomUUID().replaceAll("-", "");
    created.boards.push(boardId);
    await db.insert(schema.reviewBoards).values({
      id: boardId,
      title: "Calmer cards",
      brief: "Calmer spacing on the card",
      changes: [],
      code: [designTask.id],
      notes: [note.id],
      createdBy: real.id,
      updatedBy: real.id,
    });
    await db.insert(schema.reviewBoardDecisions).values({
      id: randomUUID().replaceAll("-", ""),
      boardId,
      version: 1,
      decision: "changes_requested",
      comment: `${person.words}, says ${person.name}`,
      userId: real.id,
    });
    // The pull request an agent opened for it (part B): its address names
    // their GitHub account, and the agent's word on it quotes them.
    const pullRequestTask = randomUUID().replaceAll("-", "");
    created.tasks.push(pullRequestTask);
    await db.insert(schema.designTasks).values({
      id: pullRequestTask,
      target: null,
      targetName: "Calmer cards",
      preset: "ship",
      count: 1,
      view: { widths: [], state: null, states: [], theme: "light" },
      status: "done",
      text: `Ask ${person.name} to review it`,
      note: `Opened for ${person.name}: ${person.words}`,
      boardId,
      prUrl: "https://github.com/mquillfeather/site/pull/7",
      createdBy: real.id,
      updatedBy: real.id,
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
    // A picture they upload for it, named for what it is.
    const png = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#c33" },
    })
      .png()
      .toBuffer();
    const uploaded = await ok<{ src: string }>(
      await call(
        "POST",
        `/api/community/images?filename=${encodeURIComponent("margot-quillfeather-passport.png")}`,
        real.cookie,
        new Uint8Array(png),
        { "content-type": "image/png", "content-length": String(png.length) },
      ),
      201,
    );
    const upload = /\/media\/([0-9a-f]{32})\//.exec(uploaded.src)?.[1];
    assert.ok(upload, uploaded.src);
    created.media.push(upload);
    // Their profile (PRD 101, part A2), members-only, with a handle, a bio,
    // a location and a link all their own, and a photo: it shows beside
    // their posts, in Admin → Users and in the media library.
    await ok(
      await call("PUT", "/api/members/profile", real.cookie, {
        handle: `margot-quill-${tag}`,
        displayName: person.name,
        bio: person.words,
        location: person.street,
        links: [
          { label: "Margot", url: `https://quillfeather-${tag}.example` },
        ],
        visibility: "members",
      }),
    );
    const profile = await ok<{ avatar: string | null }>(
      await call(
        "PUT",
        "/api/members/profile/avatar",
        real.cookie,
        new Uint8Array(png),
        { "content-type": "image/png", "content-length": String(png.length) },
      ),
    );
    const photo = /\/media\/([0-9a-f]{32})\//.exec(profile.avatar ?? "")?.[1];
    assert.ok(photo, profile.avatar ?? "No photo");
    created.media.push(photo);
    const post = await ok<{ id: string }>(
      await call(
        "POST",
        `/api/community/spaces/sweep-${tag}/posts`,
        real.cookie,
        {
          title: `Hello from ${person.name}`,
          body: `${person.words}\n\n![](${uploaded.src})`,
          link: null,
          question: false,
        },
      ),
      201,
    );
    // The demo's own welcome thread, and their reply on it.
    const samplePost = `sample_post_${tag}`;
    await db.insert(schema.communityPosts).values({
      id: samplePost,
      spaceId: space.id,
      authorId: admin.id,
      title: "Welcome, introduce yourself",
      body: "Say hello below.",
    });
    const realReply = await ok<{ id: string }>(
      await call(
        "POST",
        `/api/community/posts/${samplePost}/replies`,
        real.cookie,
        { body: `Hi all, ${person.words}. Reach me on 07700 900461` },
      ),
      201,
    );
    // Points (PRD 102, part C): they and an admin react to each other's
    // posts ten times each way, so they lead the leaderboard and show as a
    // possible reaction ring, and an admin corrects their points with a
    // reason naming them.
    const adminPost = `sweep_admin_post_${tag}`;
    await db.insert(schema.communityPosts).values({
      id: adminPost,
      spaceId: space.id,
      authorId: admin.id,
      title: "House rules",
      body: "Be kind.",
    });
    await db.insert(schema.communityReactions).values(
      reactionKeys.flatMap((reaction) => [
        { postId: post.id, userId: admin.id, reaction },
        { postId: realReply.id, userId: admin.id, reaction },
        { postId: samplePost, userId: real.id, reaction },
        { postId: adminPost, userId: real.id, reaction },
      ]),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/community/points/${real.id}`,
        admin.cookie,
        { points: 5, reason: `Thanks, ${person.name}` },
      ),
    );

    // Direct messages (PRD 118, part A): they write to an admin, and the
    // demo login has a conversation with them (made by hand: nobody can
    // message it). Its inbox and the conversation carry initials and
    // "Hidden in the demo", never their name or words.
    const toAdmin = await ok<{ id: string }>(
      await call("POST", "/api/community/messages", real.cookie, {
        userId: admin.id,
      }),
    );
    created.conversations.push(toAdmin.id);
    await ok(
      await call("POST", `/api/community/messages/${toAdmin.id}`, real.cookie, {
        body: `${person.words}. Reach me on 07700 900461`,
      }),
    );
    const demoConversation = crypto.randomUUID();
    created.conversations.push(demoConversation);
    await db.insert(schema.directConversations).values({
      id: demoConversation,
      pairKey: [real.id, viewer.id].sort().join(":"),
    });
    await db.insert(schema.directParticipants).values([
      {
        conversationId: demoConversation,
        userId: viewer.id,
        otherId: real.id,
        lastMessageAt: new Date(),
      },
      {
        conversationId: demoConversation,
        userId: real.id,
        otherId: viewer.id,
        lastMessageAt: new Date(),
      },
    ]);
    await db.insert(schema.directMessages).values({
      id: crypto.randomUUID(),
      conversationId: demoConversation,
      senderId: real.id,
      body: `${person.words}, from ${person.name}`,
    });

    // An event they host in the space (PRD 102, part B), about them, at
    // their address, which they answer going: its page, Admin's list, Who
    // answered and its calendar file all carry them.
    const communityEvent = await ok<{ id: string }>(
      await call("POST", "/api/admin/community/events", admin.cookie, {
        spaceId: space.id,
        title: `Coffee with ${person.name}`,
        description: person.words,
        startsAt: new Date(now.getTime() + 3 * 86_400_000).toISOString(),
        endsAt: new Date(
          now.getTime() + 3 * 86_400_000 + 3_600_000,
        ).toISOString(),
        timeZone: "Europe/London",
        place: "in_person",
        address: person.street,
        hostId: real.id,
        notes: person.words,
      }),
      201,
    );
    await ok(
      await call(
        "PUT",
        `/api/community/events/${communityEvent.id}/rsvp`,
        real.cookie,
        { choice: "going" },
      ),
    );

    // An event for anyone selling tickets (PRD 147, part B), one of them
    // theirs: the Tickets tab's counts and its People list carry them, and
    // their answer to its question (part B2a); their request for a ticket
    // that needs the host's yes, and their place on its waitlist (B2b).
    const ticketed = await ok<{ id: string; slug: string }>(
      await call("POST", "/api/admin/community/events", admin.cookie, {
        audience: "anyone",
        title: `Supper club ${tag}`,
        startsAt: new Date(now.getTime() + 5 * 86_400_000).toISOString(),
        endsAt: new Date(
          now.getTime() + 5 * 86_400_000 + 3_600_000,
        ).toISOString(),
        timeZone: "Europe/London",
        place: "in_person",
        address: "1 Market Square",
      }),
      201,
    );
    created.events.push(ticketed.id);
    const tiers = await ok<{ tiers: { id: string }[] }>(
      await call(
        "PUT",
        `/api/admin/events/${ticketed.id}/tickets`,
        admin.cookie,
        {
          baseUpdatedAt: null,
          tiers: [
            { name: "Seat", price: 0 },
            { name: "Guest list", price: 0, approval: true },
          ],
          settings: {
            questions: [
              { id: "note", label: "Anything we should know?", kind: "text" },
            ],
          },
        },
      ),
    );
    const seat = tiers.tiers[0]?.id;
    const guestList = tiers.tiers[1]?.id;
    assert.ok(seat && guestList);
    const requested = await ok<{ kind: string }>(
      await call("POST", `/api/events/${ticketed.slug}/checkout`, real.cookie, {
        elapsedMs: 8_000,
        buyer: { name: person.name, email: person.email },
        lines: [{ tierId: guestList, quantity: 1 }],
      }),
    );
    assert.equal(requested.kind, "requested");
    await db.insert(schema.eventTicketWaitlist).values({
      id: randomUUID(),
      eventId: ticketed.id,
      name: person.name,
      email: person.email,
      status: "waiting",
    });
    await ok(
      await call("POST", `/api/events/${ticketed.slug}/checkout`, real.cookie, {
        elapsedMs: 8_000,
        buyer: { name: person.name, email: person.email },
        lines: [{ tierId: seat, quantity: 1 }],
        attendees: [
          {
            name: "",
            email: "",
            answers: { note: "Biscuit knows I sit by the door" },
          },
        ],
      }),
    );
    // A message to its attendees (PRD 147, part C2), saved and sent by
    // them as if they were an admin: who wrote it is a person.
    const message = await ok<{ id: string }>(
      await call(
        "POST",
        `/api/admin/events/${ticketed.id}/messages`,
        admin.cookie,
      ),
    );
    await db
      .update(schema.eventMessages)
      .set({ updatedBy: real.id, sentBy: real.id })
      .where(eq(schema.eventMessages.id, message.id));

    // Their own agent over MCP (PRD 113), with full capture on: its name
    // and user agent, what they sent and what came back (their account),
    // a refused admin tool and one nobody has. The session it makes shows
    // who called.
    await ok(
      await call("PATCH", "/api/admin/mcp-analytics/settings", admin.cookie, {
        captureArguments: true,
      }),
    );
    // A version that starts like one and carries their name.
    const theirAgent = {
      cookie: real.cookie,
      name: "Margot's agent",
      version: `1.0-margot.${tag}`,
    };
    const agentCall = async (
      tool: string,
      args: Record<string, unknown>,
      agent = theirAgent,
    ) => {
      const response = await call(
        "POST",
        "/api/mcp",
        agent.cookie,
        {
          jsonrpc: "2.0",
          id: tool,
          method: "tools/call",
          params: {
            name: tool,
            arguments: args,
            _meta: {
              "io.modelcontextprotocol/protocolVersion": modernVersion,
              "io.modelcontextprotocol/clientCapabilities": {},
              "io.modelcontextprotocol/clientInfo": {
                name: agent.name,
                version: agent.version,
              },
            },
          },
        },
        {
          accept: "application/json, text/event-stream",
          "user-agent": person.ua,
          "mcp-protocol-version": modernVersion,
          "mcp-method": "tools/call",
          "mcp-name": tool,
        },
      );
      assert.equal(response.status, 200, await response.clone().text());
    };
    await agentCall("get_my_account", {});
    // A key the tool doesn't take, named for them, and a tool nobody has.
    await agentCall("get_my_subscription", {
      note: person.words,
      margot_q: 1,
    });
    await agentCall("get_form", { formId: form.id, note: person.words });
    await agentCall("margot_q", { margot_q: 1 });
    // A visitor's agent on the shared demo login: what it sent is the next
    // visitor's to read, so it's masked like anyone's.
    const demoAgent = {
      cookie: viewer.cookie,
      name: `${person.name}'s laptop`,
      version: "9-margot",
    };
    await agentCall("get_my_account", {}, demoAgent);
    await agentCall("margot.quillfeather.07700900461", {}, demoAgent);
    // The sample activity's calls (PRD 113, part A2): a `d:sample_…`
    // session of Cursor asking for a tool there isn't, which reads whole,
    // calls and all.
    const seededSession = `d:sample_sweep_${tag}`;
    await db.insert(schema.agentToolCalls).values({
      id: ids.sampleToolCall,
      tool: "create_page",
      userId: null,
      audience: "admin",
      source: "mcp",
      ok: false,
      durationMs: 3,
      errorCode: "NOT_FOUND",
      errorType: "unknown_tool",
      errorMessage: "No such tool",
      clientName: "cursor-vscode",
      clientVersion: "2.3.1",
      harness: "Cursor",
      callerKey: "n:sample_visitor_a",
      sessionKey: seededSession,
      argKeys: ["title"],
    });
    await mcpAnalytics.idle();
    const agentSessions = await ok<{
      sessions: { key: string; user: { id: string } | null }[];
    }>(await call("GET", "/api/admin/mcp-analytics/sessions", admin.cookie));
    const agentSession = agentSessions.sessions.find(
      (session) => session.user?.id === real.id,
    )?.key;
    assert.ok(agentSession, "their agent's calls make a session");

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
      if (name === "componentId") return component.id;
      if (name === "versionId" && path.startsWith("/api/admin/components/"))
        return componentVersion.id;
      if (name === "id" && path.startsWith("/api/admin/media/")) return upload;
      if (name === "postId")
        return path.startsWith("/api/community") ? post.id : "missing";
      // An account email's template and a saved version of it: the site's
      // own words with sample values, nobody's details.
      if (path.startsWith("/api/admin/email/templates/")) {
        if (name === "kind") return "resetPassword";
        if (name === "version") return "1";
      }
      if (name === "key" && path.startsWith("/api/admin/emails/"))
        return sweptEmail;
      // An event's report (PRD 147, part C3) is the ticketed one's.
      if (name === "eventId" && path.includes("/report")) return ticketed.id;
      if (name === "eventId" && path.includes("/community/events/"))
        return communityEvent.id;
      if (name === "eventId" && path.startsWith("/api/admin/events/"))
        return ticketed.id;
      if (name === "messageId" && path.startsWith("/api/admin/events/"))
        return message.id;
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
        flowId: ids.flow,
        jobId: ids.agentJobDone,
        // A campaign's reach (PRD 145, part C): none here, so a 404.
        campaignId: "missing",
        // Their agent's: a tool it called (what came back is theirs), and
        // its session.
        name: "get_my_account",
        key: agentSession,
        courseId: ids.course,
        importId: ids.courseImport,
        // The task they asked for; its files are images, none here.
        taskId: designTask.id,
        file: "image.webp",
        // The board they submitted and decided on.
        boardId,
        // A page's draft beside its live copy: the site's own words.
        side: "draft",
        eventId: ids.appEvent,
        runId: ids.hookRun,
        orderId: ids.order,
        // Their license key: cut to its last group, the device's name hidden.
        licenseId: ids.license,
        // The package they bought: its buyers by initials, emails masked.
        packageId: ids.bookingPackage,
        endpointId: ids.endpoint,
        // A link they changed: its history names them.
        linkId: ids.link,
        userId: real.id,
        // Their profile's page (members-only), which the demo login can't open.
        handle: `margot-quill-${tag}`,
        organizationId: ids.sharedOrg,
        conversationId: demoConversation,
        slug,
        // A starting email template, drawn from the site's own posts and
        // products.
        templateId: "announcement",
        // Nothing of a person's lives under these; they answer 404. (A
        // segment is rules; its count is numbers.)
        id: "missing",
        segmentId: "missing",
        answerId: "missing",
        language: "fr",
        experimentId: "missing",
        termId: "missing",
        versionId: "missing",
        productId: "missing",
        feedId: "missing",
        paywallId: "missing",
        // A calendar feed's secret address: only its member's, never the
        // viewer's.
        token: "missing",
      };
      return values[name];
    };
    const reachable = (path: string) =>
      path.startsWith("/api/admin/") ||
      path.startsWith("/api/community") ||
      // A workspace's audit and SSO; its billing reads Stripe, which tests
      // never call.
      /^\/api\/organizations\/:organizationId\/(audit|sso)/.test(path) ||
      // The account's own pages.
      /^\/api\/(me|account\/|members\/home|affiliates\/me)/.test(path);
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
    // The ticketed event's People list, where their ticket is a row.
    {
      const path = `/api/admin/community/events/${ticketed.id}/attendees`;
      const own = await ok<{
        attendees: { ticket?: { answers: { value: string }[] } }[];
      }>(await call("GET", path, admin.cookie));
      assert.ok(
        own.attendees.some((row) => row.ticket),
        "their ticket is on the People list",
      );
      assert.ok(
        own.attendees.some((row) =>
          row.ticket?.answers.some((answer) =>
            answer.value.includes("Biscuit"),
          ),
        ),
        "with their answer",
      );
      const response = await call("GET", path, viewer.cookie);
      sweep(`GET ${path} (${response.status})`, await response.text());
    }
    // The Tickets tab's requests and waitlist (part B2b), theirs for an
    // admin; the sweep above read them as the viewer.
    {
      const own = await ok<{
        requests: { email: string }[];
        waitlist: { email: string }[];
      }>(
        await call(
          "GET",
          `/api/admin/events/${ticketed.id}/tickets`,
          admin.cookie,
        ),
      );
      assert.ok(
        own.requests.some((row) => row.email === person.email),
        "their request is on the Tickets tab",
      );
      assert.ok(
        own.waitlist.some((row) => row.email === person.email),
        "and their place on the waitlist",
      );
    }
    // Their license key, whole for an admin with its device's name; the
    // sweep above read it as the viewer.
    {
      const own = await ok<{ key: string; instances: { name: string }[] }>(
        await call(
          "GET",
          `/api/admin/store/licenses/${ids.license}`,
          admin.cookie,
        ),
      );
      assert.equal(own.key, licenseKey, "the admin reads the key whole");
      assert.equal(own.instances[0]?.name, `${person.name}'s MacBook`);
      assert.equal(
        answered.get("/api/admin/store/licenses/:licenseId"),
        200,
        "the viewer read it too",
      );
    }
    // Their booking, whole for an admin; the sweep above read the list as
    // the viewer.
    {
      const own = await ok<{
        bookings: { id: string; email: string; note: string }[];
      }>(await call("GET", "/api/admin/bookings", admin.cookie));
      const theirs = own.bookings.find((row) => row.id === ids.booking);
      assert.equal(theirs?.email, person.email, "the admin reads it whole");
      assert.equal(theirs?.note, person.words);
      assert.equal(answered.get("/api/admin/bookings"), 200);
      // The calendar: its host only for an admin, never its address.
      const calendar = await call(
        "GET",
        "/api/admin/bookings/calendar",
        admin.cookie,
      );
      const calendarText = await calendar.text();
      assert.equal(calendar.status, 200, calendarText);
      assert.equal(
        JSON.parse(calendarText).address,
        `cal-${tag}.example.test/…`,
      );
      assert.ok(!calendarText.includes(`calsecret${tag}`));
      assert.equal(answered.get("/api/admin/bookings/calendar"), 200);
      // The package they bought: its buyers whole for an admin.
      const bought = await ok<{
        buyers: { id: string; name: string; email: string; left: number }[];
      }>(
        await call(
          "GET",
          `/api/admin/bookings/packages/${ids.bookingPackage}`,
          admin.cookie,
        ),
      );
      const buyer = bought.buyers.find((row) => row.id === ids.bookingCredit);
      assert.equal(buyer?.email, person.email, "the admin reads it whole");
      assert.equal(buyer?.name, person.name);
      assert.equal(buyer?.left, 4);
      assert.equal(
        answered.get("/api/admin/bookings/packages/:packageId"),
        200,
        "the viewer read it too",
      );
      assert.equal(answered.get("/api/admin/bookings/packages"), 200);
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
      "/api/admin/store/licenses",
      `/api/admin/courses/${ids.course}/students`,
      "/api/community/search",
      "/api/community/members",
      "/api/community/directory",
      "/api/admin/community/points",
    ])
      for (const q of ["quillfeather", person.email, "biscuit"]) {
        const response = await call(
          "GET",
          `${path}?q=${encodeURIComponent(q)}`,
          viewer.cookie,
        );
        sweep(`GET ${path}?q=${q} (${response.status})`, await response.text());
      }
    // The Share button's read of the course their link was made for.
    {
      const response = await call(
        "GET",
        `/api/admin/links/share?kind=course&id=${ids.course}`,
        viewer.cookie,
      );
      assert.equal(response.status, 200, "the viewer reads the course's link");
      sweep(
        `GET /api/admin/links/share (${response.status})`,
        await response.text(),
      );
    }
    // Their agent's calls from every side: each tool it called, its
    // sessions by tool, and the usage filtered to its own name, which
    // matches nothing for a viewer (it would confirm the caller).
    for (const path of [
      "/api/admin/mcp-analytics/tools/get_my_subscription?range=24h",
      "/api/admin/mcp-analytics/tools/get_form?range=24h",
      "/api/admin/mcp-analytics/sessions?tool=get_my_account",
      `/api/admin/mcp-analytics/usage?range=24h&harness=${encodeURIComponent("Other (Margot's agent)")}`,
      "/api/admin/mcp-analytics/tools/margot_q?range=24h",
      "/api/admin/mcp-analytics/sessions?tool=margot_q",
      "/api/admin/agent-tools/calls?tool=margot_q",
    ]) {
      const response = await call("GET", path, viewer.cookie);
      assert.equal(response.status, 200, `${path} answered the viewer`);
      sweep(`GET ${path}`, await response.text());
    }
    // Their made-up tool and key read as such, and the made-up tool, asked
    // for by name, opens empty (an admin sees it, below).
    const agentUsage = await ok<{ tools: { tool: string; calls: number }[] }>(
      await call(
        "GET",
        "/api/admin/mcp-analytics/usage?range=24h",
        viewer.cookie,
      ),
    );
    assert.ok(
      agentUsage.tools.some(
        (tool) => tool.tool === "Unknown tool" && tool.calls > 0,
      ),
      "a tool nobody has reads Unknown tool",
    );
    const agentKeys = await ok<{ parameters: { key: string }[] }>(
      await call(
        "GET",
        "/api/admin/mcp-analytics/tools/get_my_subscription?range=24h",
        viewer.cookie,
      ),
    );
    assert.ok(
      agentKeys.parameters.some((each) =>
        /^Other keys \(\d+\)$/.test(each.key),
      ),
      "a key the tool doesn't take is counted, not named",
    );
    const madeUp = await ok<{ calls: number }>(
      await call(
        "GET",
        "/api/admin/mcp-analytics/tools/margot_q?range=24h",
        viewer.cookie,
      ),
    );
    assert.equal(madeUp.calls, 0);
    // A filter on their client's own name says it was hidden, as it is.
    const filtered = await ok<{ harness: string | null }>(
      await call(
        "GET",
        `/api/admin/mcp-analytics/usage?range=24h&harness=${encodeURIComponent(`Other (${demoAgent.name})`)}`,
        viewer.cookie,
      ),
    );
    assert.equal(filtered.harness, "(hidden in the demo)");
    // The demo login's own session is masked like anyone's: every visitor
    // shares it.
    const demoSessions = await ok<{
      sessions: {
        key: string;
        harness: string | null;
        clientVersion: string | null;
        user: { id: string } | null;
        tools: string[];
      }[];
    }>(await call("GET", "/api/admin/mcp-analytics/sessions", viewer.cookie));
    const demoSession = demoSessions.sessions.find(
      (session) => session.user?.id === viewer.id,
    );
    assert.ok(demoSession, "the demo login's agent makes a session");
    assert.equal(demoSession.harness, "Other (M. Q. L.)");
    assert.equal(demoSession.clientVersion, hiddenInDemo);
    assert.ok(demoSession.tools.includes("Unknown tool"));
    // The sample session and its client read whole, and filter as named.
    const seeded = await ok<{
      session: { harness: string | null; tools: string[] };
      calls: { tool: string; harness: string | null }[];
    }>(
      await call(
        "GET",
        `/api/admin/mcp-analytics/sessions/${encodeURIComponent(seededSession)}`,
        viewer.cookie,
      ),
    );
    assert.equal(seeded.session.harness, "Cursor");
    assert.deepEqual(seeded.session.tools, ["create_page"]);
    assert.equal(seeded.calls[0]?.harness, "Cursor");
    const seededUsage = await ok<{ totals: { calls: number } }>(
      await call(
        "GET",
        "/api/admin/mcp-analytics/usage?range=24h&harness=Cursor",
        viewer.cookie,
      ),
    );
    assert.ok(seededUsage.totals.calls > 0, "the sample's client filters");
    // The feedback form's answers and scores, and each showcase form's
    // (PRD 106): its inbox, an answer in it, its results and scores.
    for (const path of [
      `/api/admin/forms/${feedback.id}/submissions`,
      `/api/admin/forms/${feedback.id}/scores?days=7`,
      `/api/admin/forms/${feedback.id}/results`,
      ...showcases.flatMap((showcase) => [
        `/api/admin/forms/${showcase.id}/submissions`,
        `/api/admin/forms/${showcase.id}/submissions?q=quillfeather`,
        `/api/admin/forms/${showcase.id}/submissions/${showcase.answer}`,
        `/api/admin/forms/${showcase.id}/scores?days=7`,
        `/api/admin/forms/${showcase.id}/results`,
      ]),
    ]) {
      const response = await call("GET", path, viewer.cookie);
      sweep(`GET ${path} (${response.status})`, await response.text());
    }
    // Each showcase's answer is really read, the address masked.
    for (const showcase of showcases) {
      const inbox = await ok<{ submissions: { id: string; email: string }[] }>(
        await call(
          "GET",
          `/api/admin/forms/${showcase.id}/submissions`,
          viewer.cookie,
        ),
      );
      const listed = inbox.submissions.find(
        (each) => each.id === showcase.answer,
      );
      assert.ok(listed, `the viewer reads ${showcase.slug}'s answer`);
      if (showcase.asksEmail) assert.match(listed.email, /^m•••@f•••/);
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
    // The whole audit log's newest page, which holds what the real writers
    // above stored.
    const auditPage = await call(
      "GET",
      "/api/admin/audit?pageSize=100",
      viewer.cookie,
    );
    sweep("GET /api/admin/audit?pageSize=100", await auditPage.text());

    /* Better Auth's own reads -------------------------------------------- */

    // Every GET it has, read from `auth.api` so a new one is swept too. Its
    // organisation reads hold a workspace's members and invitations; the
    // viewer is an admin of the shared one, its active workspace.
    // Choosing it is a write the viewer may make, and it answers with the
    // workspace.
    const activated = await call(
      "POST",
      "/api/auth/organization/set-active",
      viewer.cookie,
      { organizationId: ids.sharedOrg },
    );
    const activatedText = await activated.text();
    assert.equal(activated.status, 200, activatedText);
    sweep("POST /api/auth/organization/set-active", activatedText);
    assert.equal(JSON.parse(activatedText).id, ids.sharedOrg);
    const authQuery: Record<string, string> = {
      "/organization/get-full-organization": `organizationId=${ids.sharedOrg}`,
      "/organization/get-organization": `organizationId=${ids.sharedOrg}`,
      "/organization/list-members": `organizationId=${ids.sharedOrg}`,
      "/organization/list-invitations": `organizationId=${ids.sharedOrg}`,
      "/organization/get-invitation": `id=${toDemo.id}`,
      "/organization/get-active-member-role": `userId=${real.id}`,
      "/admin/get-user": `id=${real.id}`,
      "/admin/list-users": "limit=100",
    };
    const authPaths = Object.values(
      auth.api as unknown as Record<
        string,
        { path?: string; options?: { method?: string | string[] } }
      >,
    )
      .filter((endpoint) => {
        const method = endpoint?.options?.method;
        return (
          method === "GET" || (Array.isArray(method) && method.includes("GET"))
        );
      })
      .flatMap((endpoint) => (endpoint.path ? [endpoint.path] : []))
      .sort();
    assert.ok(authPaths.includes("/organization/list-members"));
    const authAnswered = new Map<string, number>();
    for (const path of authPaths) {
      const query = authQuery[path];
      const url = `/api/auth${path.replace(/:\w+/g, "missing")}${query ? `?${query}` : ""}`;
      const response = await call("GET", url, viewer.cookie);
      authAnswered.set(path, response.status);
      sweep(`GET /api/auth${path} (${response.status})`, await response.text());
    }
    t.diagnostic(
      `swept ${authPaths.length} Better Auth GETs: ${[...authAnswered]
        .map(([path, status]) => `${path} ${status}`)
        .join(", ")}`,
    );
    const listed = await call(
      "POST",
      "/api/agent/tools/list_media",
      viewer.cookie,
      { input: {} },
    );
    sweep(`tool list_media {} (${listed.status})`, await listed.text());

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
        bookingId: ids.booking,
        componentId: component.id,
        // The ticketed event, for its report and attendees (PRD 147, C3).
        event: ticketed.id,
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
    // A viewer's tool calls are limited per minute (60 per user), and there
    // are more tools than that: a call the limit refuses waits out its
    // Retry-After and goes again, so every tool's answer is swept.
    const callTool = async (name: string, input: Record<string, unknown>) => {
      for (let attempt = 0; ; attempt++) {
        const response = await call(
          "POST",
          `/api/agent/tools/${name}`,
          viewer.cookie,
          { input },
        );
        if (response.status !== 429 || attempt === 3) return response;
        const wait = Number(response.headers.get("retry-after") ?? "60");
        await new Promise((resolve) => setTimeout(resolve, (wait + 1) * 1000));
      }
    };
    // The event tools' readers answer it, masked (PRD 147, part C3).
    for (const name of ["get_event_report", "list_event_attendees"]) {
      const response = await callTool(name, { event: ticketed.id });
      const text = await response.text();
      assert.equal(response.status, 200, `${name}: ${text}`);
      sweep(`tool ${name} (event)`, text);
    }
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
      const response = await callTool(tool.name, input);
      const text = await response.text();
      const outcome = response.status;
      if (outcome !== 200) unanswered.push(`${tool.name} ${outcome}`);
      toolOutcomes.set(
        String(outcome),
        (toolOutcomes.get(String(outcome)) ?? 0) + 1,
      );
      sweep(`tool ${tool.name} (${outcome})`, text);
    }
    // Every tool was called and its answer swept: none was turned away.
    assert.equal(
      toolOutcomes.get("429") ?? 0,
      0,
      `tools the rate limit refused: ${unanswered.join(", ")}`,
    );
    assert.equal(
      [...toolOutcomes.values()].reduce((sum, count) => sum + count, 0),
      tools.length,
    );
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

    /* Affiliates' links in Admin → Links (PRD 148 part C2) --------------- */

    // Margot approved for a moment: her code and a link of hers carry her
    // name, so among the short links a viewer sees neither (only the demo's
    // sample affiliate's), nor their numbers, codes or stats.
    try {
      await db
        .update(schema.affiliates)
        .set({ status: "approved", code: herAffiliateCode })
        .where(eq(schema.affiliates.id, ids.affiliate));
      await db.insert(schema.affiliateLinks).values({
        id: ids.affiliateLink,
        affiliateId: ids.affiliate,
        key: herAffiliateLink,
        destination: "/pricing",
      });
      const listed = await ok<{
        links: { id: string; key: string; affiliate?: { id: string } | null }[];
      }>(await call("GET", "/api/admin/links?kind=affiliates", admin.cookie));
      const hers = listed.links.filter(
        (link) => link.affiliate?.id === ids.affiliate,
      );
      assert.deepEqual(
        hers.map((link) => link.key).sort(),
        [herAffiliateCode, herAffiliateLink].sort(),
        "an admin sees her links",
      );
      // A day of clicks on each, for Analytics → Links.
      await db.insert(schema.shortLinkDays).values(
        hers.map((link) => ({
          linkId: link.id,
          day: now.toISOString().slice(0, 10),
          clicks: 90_000,
          uniqueClicks: 1,
        })),
      );
      const herPaths = hers.flatMap((link) => [
        `/api/admin/links/${link.id}`,
        `/api/admin/links/${link.id}/stats`,
        `/api/admin/links/${link.id}/qr.svg`,
        `/api/admin/links/${link.id}/qr.png`,
        `/api/admin/links/${link.id}/qr.pdf`,
      ]);
      for (const path of [
        "/api/admin/links",
        "/api/admin/links?kind=affiliates",
        "/api/admin/links?q=quillfeather",
        "/api/admin/links?q=margot",
        "/api/admin/links?archived=true",
        "/api/admin/links/export.csv",
        "/api/admin/analytics/links?days=30",
        ...herPaths,
      ]) {
        const response = await call("GET", path, viewer.cookie);
        if (herPaths.includes(path))
          assert.equal(response.status, 404, `${path} is hidden`);
        sweep(`GET ${path} (${response.status})`, await response.text());
      }
      // The tools, by her links' ids (their keys carry her name).
      for (const [name, input] of [
        ["list_links", {}],
        ["list_links", { kind: "affiliates" }],
        ["list_links", { q: "quillfeather" }],
        ...hers.flatMap((link) => [
          ["get_link_stats", { link: link.id }],
          ["get_link_qr_code", { link: link.id }],
        ]),
      ] as const) {
        const response = await call(
          "POST",
          `/api/agent/tools/${name}`,
          viewer.cookie,
          { input },
        );
        sweep(`tool ${name} (${response.status})`, await response.text());
      }

      // Admin → Affiliates while she's approved: her code, her named link
      // and a coupon code of hers carry her name, so each reads masked,
      // while an admin still sees them whole.
      await db.insert(schema.affiliateCoupons).values({
        id: `cpn_${tag}`,
        affiliateId: ids.affiliate,
        code: herCoupon,
        stripePromotionCodeId: `promo_${tag}`,
        stripeCouponId: `coupon_${tag}`,
        discount: { percentOff: 10, months: null },
      });
      const whole = await ok<{
        affiliate: { code: string | null; link: string | null };
        links: { key: string }[];
      }>(
        await call(
          "GET",
          `/api/admin/affiliates/${ids.affiliate}`,
          admin.cookie,
        ),
      );
      assert.equal(whole.affiliate.code, herAffiliateCode);
      assert.ok(whole.affiliate.link?.includes(herAffiliateCode));
      assert.ok(whole.links.some((link) => link.key === herAffiliateLink));
      const coupons = await ok<{ coupons: { code: string }[] }>(
        await call(
          "GET",
          `/api/admin/affiliates/${ids.affiliate}/coupons`,
          admin.cookie,
        ),
      );
      assert.ok(coupons.coupons.some((coupon) => coupon.code === herCoupon));
      for (const path of [
        "/api/admin/affiliates",
        "/api/admin/affiliates/overview",
        "/api/admin/affiliates/flags",
        "/api/admin/affiliates/commissions",
        "/api/admin/affiliates/payouts",
        `/api/admin/affiliates/statements/${month}`,
        "/api/admin/affiliates/statements/2026-11",
        "/api/admin/affiliates/groups/default",
        `/api/admin/affiliates/${ids.affiliate}`,
        `/api/admin/affiliates/${ids.affiliate}/links`,
        `/api/admin/affiliates/${ids.affiliate}/coupons`,
      ]) {
        const response = await call("GET", path, viewer.cookie);
        assert.equal(response.status, 200, `${path} answers a viewer`);
        sweep(`GET ${path} (${response.status})`, await response.text());
      }
    } finally {
      await db
        .delete(schema.affiliateCoupons)
        .where(eq(schema.affiliateCoupons.id, `cpn_${tag}`));
      await db
        .update(schema.affiliates)
        .set({ status: "applied", code: null })
        .where(eq(schema.affiliates.id, ids.affiliate));
      await db
        .delete(schema.affiliateLinks)
        .where(eq(schema.affiliateLinks.id, ids.affiliateLink));
      await db
        .delete(schema.shortLinks)
        .where(
          inArray(schema.shortLinks.key, [herAffiliateCode, herAffiliateLink]),
        );
    }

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
      "/api/admin/store/orders/:orderId/invoice",
      "/api/admin/community/events/:eventId/report",
      "/api/admin/analytics/events",
      "/api/admin/store/meta",
      "/api/admin/courses/:courseId/students",
      "/api/admin/agent-tools/proposals",
      "/api/admin/agent-tools/calls",
      "/api/admin/automations/:recipe/runs",
      "/api/admin/developers/runs/:runId",
      "/api/admin/developers/hooks",
      "/api/admin/newsletter/suppressions",
      "/api/admin/pages/:pageId/comments",
      "/api/admin/emails/:key/comments",
      "/api/admin/emails/:key/versions",
      "/api/admin/design/annotations",
      "/api/admin/design/inbox",
      "/api/admin/design/tasks",
      "/api/admin/design/tasks/:taskId",
      "/api/community/feed",
      "/api/community/posts/:postId",
      "/api/organizations/:organizationId/audit",
      "/api/admin/mcp-analytics/usage",
      "/api/admin/mcp-analytics/tools/:name",
      "/api/admin/mcp-analytics/sessions",
      "/api/admin/mcp-analytics/sessions/:key",
      "/api/admin/automations/flows/:flowId/people",
      "/api/admin/automations/flows/:flowId/activity",
    ])
      assert.equal(answered.get(path), 200, `${path} answered the viewer`);
    // And the agent tool that reads the same numbers.
    assert.ok(
      tools.some((tool) => tool.name === "get_mcp_usage"),
      "a viewer may read MCP usage",
    );
    assert.ok(
      !unanswered.some((each) => each.startsWith("get_mcp_usage ")),
      "get_mcp_usage answered the viewer",
    );

    // Better Auth's reads that hold people answered, so none was skipped.
    for (const path of [
      "/organization/list",
      "/organization/get-full-organization",
      "/organization/get-organization",
      "/organization/list-members",
      "/organization/list-invitations",
      "/organization/list-user-invitations",
      "/organization/get-invitation",
      "/organization/get-active-member",
    ])
      assert.equal(authAnswered.get(path), 200, `/api/auth${path} answered`);
    // The invitation to the demo's own address reads whole, but not who
    // sent it or the workspace's name.
    const sent = await ok<{ email: string; organizationName: string }[]>(
      await call(
        "GET",
        "/api/auth/organization/list-user-invitations",
        viewer.cookie,
      ),
    );
    const mine = sent.find((each) => each.email === viewer.email);
    assert.ok(mine, "the viewer sees its own invitation");
    assert.equal(mine.organizationName, "M. Q. S.");
    // The demo's own audit tour reads whole, even with no target id.
    type Entry = {
      id: string;
      targetId: string | null;
      actorEmail: string | null;
      targetLabel: string | null;
      details: Record<string, unknown> | null;
    };
    const tour = await ok<{ entries: Entry[] }>(
      await call(
        "GET",
        `/api/organizations/${ids.sharedOrg}/audit`,
        viewer.cookie,
      ),
    );
    const toured = tour.entries.find((entry) => entry.id === ids.sampleAudit);
    assert.ok(toured, "the sample tour is in the workspace's audit");
    assert.equal(toured.actorEmail, `priya.${tag}@northwind.example`);
    assert.equal(toured.targetLabel, `lena.${tag}@northwind.example`);
    assert.deepEqual(toured.details, {
      role: "member",
      email: `lena.${tag}@northwind.example`,
    });
    // An impersonation's one-word reason is a person's words, not a code.
    const impersonations = await ok<{ entries: Entry[] }>(
      await call(
        "GET",
        "/api/admin/audit?action=user.impersonation_started",
        viewer.cookie,
      ),
    );
    const impersonation = impersonations.entries.find(
      (entry) => entry.targetId === real.id,
    );
    assert.ok(impersonation, "the impersonation is in the audit log");
    assert.equal(impersonation.details?.reason, hiddenInDemo);
    // Their second workspace's metadata is hidden whole, and the keys they
    // made up are counted, not named.
    const createdOrgs = await call(
      "GET",
      "/api/admin/audit?action=organization.created&pageSize=50",
      viewer.cookie,
    );
    const createdText = await createdOrgs.clone().text();
    sweep("GET /api/admin/audit?action=organization.created", createdText);
    const craftedEntry = (
      (await createdOrgs.json()) as { entries: Entry[] }
    ).entries.find((entry) => entry.targetId === crafted.id);
    assert.ok(craftedEntry, "the crafted workspace is in the audit log");
    assert.equal(craftedEntry.details?.metadata, hiddenInDemo);
    assert.ok(
      Object.keys(craftedEntry.details ?? {}).some((key) =>
        /^Other keys \(\d+\)$/.test(key),
      ),
      "keys nobody named are counted",
    );
    // Their note reads as a page's comments do: initials, no avatar, the
    // words hidden, the demo's own mention whole; where it's pinned and
    // its task read whole. Their task reads whole but for who asked, and
    // the task made from their note hides the note's words.
    type Person = { id: string; name: string; image?: string | null };
    const notes = await ok<{
      annotations: {
        id: string;
        pin: { element: { name: string } };
        task: { id: string; note: string | null } | null;
        resolvedBy: Person | null;
        comments: { author: Person | null; body: string; mentions: Person[] }[];
      }[];
    }>(
      await call(
        "GET",
        `/api/admin/design/annotations?component=${encodeURIComponent(designTarget)}`,
        viewer.cookie,
      ),
    );
    const theirNote = notes.annotations.find((each) => each.id === note.id);
    assert.ok(theirNote, "the viewer sees their note");
    assert.equal(theirNote.pin.element.name, "Heading");
    assert.ok(theirNote.task, "the note's task is named");
    assert.equal(theirNote.task.note, hiddenInDemo);
    assert.equal(theirNote.resolvedBy?.name, "M. Q.");
    const [noted, replied] = theirNote.comments;
    assert.equal(noted?.author?.name, "M. Q.");
    assert.equal(noted?.author?.image, null);
    assert.equal(noted?.body, hiddenInDemo);
    assert.equal(replied?.body, hiddenInDemo);
    const ownMention = noted?.mentions.find((each) => each.id === viewer.id);
    assert.equal(ownMention?.name, "sweep-viewer");
    type Task = {
      id: string;
      preset: string;
      text: string;
      note: string | null;
      files: { name: string; note: string }[];
      createdBy: Person | null;
    };
    const asked = await ok<Task>(
      await call(
        "GET",
        `/api/admin/design/tasks/${designTask.id}`,
        viewer.cookie,
      ),
    );
    assert.equal(asked.text, "Calmer spacing on the card");
    assert.equal(asked.createdBy?.name, "M. Q.");
    const taskList = await ok<{ tasks: Task[] }>(
      await call(
        "GET",
        `/api/admin/design/tasks?target=${encodeURIComponent(designTarget)}`,
        viewer.cookie,
      ),
    );
    const fromNote = taskList.tasks.find(
      (each) => each.id === theirNote.task?.id,
    );
    assert.equal(fromNote?.preset, "fix");
    assert.equal(fromNote?.text, hiddenInDemo);
    // The agent's word on it can quote the note: hidden, on its files too.
    assert.equal(fromNote?.note, hiddenInDemo);
    assert.deepEqual(fromNote?.files, [
      { ...fromNote?.files[0], note: hiddenInDemo },
    ]);
    assert.equal(fromNote?.files[0]?.name, "Calm");
    // The agent's calls on their note hide what it would post and what
    // came back (the note and its replies), whatever the tool calls them;
    // an admin reads them whole.
    type Proposal = {
      id: string;
      input: Record<string, unknown>;
      result: Record<string, unknown> | null;
    };
    const proposalsAs = async (cookie: string, status: string) =>
      (
        await ok<{ proposals: Proposal[] }>(
          await call(
            "GET",
            `/api/admin/agent-tools/proposals?status=${status}`,
            cookie,
          ),
        )
      ).proposals;
    const proposalIn = (list: Proposal[], id: string) => {
      const found = list.find((each) => each.id === id);
      assert.ok(found, `proposal ${id} is listed`);
      return found;
    };
    const waiting = await proposalsAs(viewer.cookie, "pending");
    const decided = await proposalsAs(viewer.cookie, "decided");
    assert.equal(
      proposalIn(waiting, proposed.replyWaiting).input.text,
      hiddenInDemo,
    );
    assert.equal(
      proposalIn(waiting, proposed.fixedWaiting).input.note,
      hiddenInDemo,
    );
    const decidedAsAdmin = await proposalsAs(admin.cookie, "decided");
    for (const id of [proposed.reply, proposed.fixed]) {
      const whole = proposalIn(decidedAsAdmin, id).result?.annotation as
        | { text: string; replies: { text: string }[] }
        | undefined;
      assert.match(whole?.text ?? "", /Biscuit knows/, id);
      assert.ok(
        whole?.replies.some((reply) => reply.text.includes(person.name)),
        id,
      );
      const shown = proposalIn(decided, id);
      assert.equal(shown.result?.annotation, undefined, id);
      assert.deepEqual(found(JSON.stringify(shown)), [], id);
    }
    assert.equal(
      taskList.tasks.find((each) => each.id === designTask.id)?.text,
      "Calmer spacing on the card",
    );
    // What an admin wrote in a comment or a note is hidden in the audit
    // log, though a page's own changes read whole there.
    for (const action of ["page.comment_added", "annotation.added"]) {
      const logged = await ok<{ entries: Entry[] }>(
        await call("GET", `/api/admin/audit?action=${action}`, viewer.cookie),
      );
      const entry = logged.entries.find((each) =>
        [page.id, note.id].includes(each.targetId ?? ""),
      );
      assert.ok(entry, `${action} is in the audit log`);
      assert.equal(entry.details?.body, hiddenInDemo, action);
    }
    // What was asked of the agent is the design work: whole.
    const askedLog = await ok<{ entries: Entry[] }>(
      await call(
        "GET",
        "/api/admin/audit?action=design_task.created",
        viewer.cookie,
      ),
    );
    const askedEntry = askedLog.entries.find(
      (each) => each.targetId === designTask.id,
    );
    assert.ok(askedEntry, "the task is in the audit log");
    assert.equal(askedEntry.details?.target, designTarget);

    /* Filters on a real person ------------------------------------------- */

    // The audit log filtered to their address or id finds nothing, so a
    // count can't tell whether they were ever suppressed (PRD 114).
    for (const filter of [
      `targetId=${encodeURIComponent(person.email)}`,
      `actorId=${real.id}`,
    ]) {
      const viewed = await ok<{ total: number }>(
        await call("GET", `/api/admin/audit?${filter}`, viewer.cookie),
      );
      assert.equal(viewed.total, 0, `a viewer's ${filter} finds nothing`);
      const seen = await ok<{ total: number }>(
        await call("GET", `/api/admin/audit?${filter}`, admin.cookie),
      );
      assert.ok(seen.total > 0, `an admin's ${filter} finds them`);
    }
    // A member's upload isn't the site's: the library leaves it out.
    const library = await ok<{ assets: { id: string }[] }>(
      await call("GET", "/api/admin/media?folder=Community", viewer.cookie),
    );
    assert.ok(!library.assets.some((asset) => asset.id === upload));
    assert.equal(
      (await call("GET", `/api/admin/media/${upload}`, viewer.cookie)).status,
      404,
    );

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
    // Every CSV the API serves is declared as carrying people or not: the
    // routes shaped like an export and those the OpenAPI document says
    // answer CSV. An export of people is refused; one of the site's own
    // content or counts (the glossary) reads like any page, and the sweep
    // above found no one in it.
    const spec = await ok<{
      paths: Record<
        string,
        { get?: { responses?: Record<string, { content?: object }> } }
      >;
    }>(await call("GET", "/openapi.json"));
    const asDeclared = (path: string) =>
      path.replace(/:(\w+)/g, "{$1}").replace(/^(?!\/api\/)/, "/api");
    const csvRoutes = new Set([
      ...paths.filter((path) => /\/export$|\.csv$/.test(path)).map(asDeclared),
      ...Object.entries(spec.paths)
        .filter(([, item]) =>
          Object.values(item.get?.responses ?? {}).some(
            (response) => response.content && "text/csv" in response.content,
          ),
        )
        .map(([path]) => asDeclared(path)),
    ]);
    const people: readonly string[] = csvExports.people;
    const content: readonly string[] = csvExports.content;
    assert.ok(csvRoutes.has("/api/admin/glossary/export.csv"));
    for (const path of csvRoutes) {
      assert.ok(
        people.includes(path) !== content.includes(path),
        `${path} is declared in csvExports as carrying people or not, once`,
      );
      const status = answered.get(path.replace(/\{(\w+)\}/g, ":$1"));
      if (people.includes(path))
        assert.equal(status, 403, `${path} is refused to the viewer`);
      else assert.notEqual(status, 403, `${path} reads for the viewer`);
    }
    assert.equal(answered.get("/api/admin/glossary/export.csv"), 200);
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
      `/api/admin/forms/${checklist.id}/submissions`,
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
      "/api/admin/components",
      `/api/admin/components/${component.id}`,
      `/api/admin/components/${component.id}/versions`,
      `/api/admin/components/${component.id}/versions/${componentVersion.id}`,
      `/api/admin/components/${component.id}/presence`,
      "/api/admin/page-presence",
      `/api/admin/design/annotations?component=${encodeURIComponent(designTarget)}`,
      `/api/admin/design/tasks?target=${encodeURIComponent(designTarget)}`,
      `/api/admin/design/tasks/${designTask.id}`,
      "/api/admin/design/boards",
      `/api/admin/design/boards/${boardId}`,
      "/api/admin/audit?action=page.comment_added",
      "/api/admin/audit?action=annotation.added",
      `/api/community/posts/${post.id}`,
      `/api/organizations/${ids.sharedOrg}/audit`,
      "/api/admin/media?folder=Community",
      `/api/admin/audit?targetId=${encodeURIComponent(person.email)}`,
      `/api/auth/organization/list-members?organizationId=${ids.sharedOrg}`,
      `/api/auth/organization/list-invitations?organizationId=${ids.sharedOrg}`,
      "/api/admin/mcp-analytics/sessions",
      `/api/admin/mcp-analytics/sessions/${encodeURIComponent(agentSession)}`,
      "/api/admin/mcp-analytics/tools/get_my_account?range=24h",
      "/api/admin/mcp-analytics/tools/get_my_subscription?range=24h",
      "/api/admin/mcp-analytics/tools/margot_q?range=24h",
      "/api/admin/mcp-analytics/usage?range=24h",
    ]) {
      // A workspace's audit and members are its own: the person owns it.
      const response = await call(
        "GET",
        path,
        path.startsWith("/api/organizations/") ||
          path.startsWith("/api/auth/organization/")
          ? real.cookie
          : admin.cookie,
      );
      const text = await response.text();
      assert.equal(response.status, 200, `${path}: ${text}`);
      assert.ok(found(text).length > 0, `an admin sees the person at ${path}`);
    }
    // The showcase forms keep only their answers (PRD 106), so an admin
    // reads the address the launch checklist asks for, sent on to its
    // download, and nothing else of the person in any of them.
    for (const showcase of showcases) {
      const path = `/api/admin/forms/${showcase.id}/submissions/${showcase.answer}`;
      const response = await call("GET", path, admin.cookie);
      const text = await response.text();
      assert.equal(response.status, 200, `${path}: ${text}`);
      assert.deepEqual(
        found(text),
        showcase.asksEmail ? ["first name", "surname"] : [],
        `${path} keeps only its answers`,
      );
      if (showcase.asksEmail) assert.ok(text.includes(checklistEmail));
    }
    const checklistDownload = await call(
      "GET",
      `/api/admin/audience/downloads/${ids.download}`,
      admin.cookie,
    );
    assert.ok(
      (await checklistDownload.text()).includes(checklistEmail),
      "an admin sees who the launch checklist was sent to",
    );
    // Their own workspace, chosen by them, reads whole.
    const chosen = await call(
      "POST",
      "/api/auth/organization/set-active",
      real.cookie,
      { organizationId: ids.org },
    );
    const chosenText = await chosen.text();
    assert.equal(chosen.status, 200, chosenText);
    assert.ok(chosenText.includes("Quillfeather Studio"));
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
    await db.delete(schema.bookingCalendar).catch(() => {});
    await db
      .delete(schema.bookingCredits)
      .where(eq(schema.bookingCredits.id, ids.bookingCredit))
      .catch(() => {});
    await db
      .delete(schema.bookingPackages)
      .where(eq(schema.bookingPackages.id, ids.bookingPackage))
      .catch(() => {});
    await db
      .delete(schema.bookings)
      .where(eq(schema.bookings.id, ids.booking))
      .catch(() => {});
    await db
      .delete(schema.bookingTypes)
      .where(eq(schema.bookingTypes.id, ids.bookingType))
      .catch(() => {});
    await db
      .delete(schema.pageCommentThreads)
      .where(eq(schema.pageCommentThreads.id, ids.emailThread))
      .catch(() => {});
    await db
      .delete(schema.emailVersions)
      .where(eq(schema.emailVersions.id, ids.emailVersion))
      .catch(() => {});
    if (created.tasks.length)
      await db
        .delete(schema.designTasks)
        .where(inArray(schema.designTasks.id, created.tasks))
        .catch(() => {});
    if (created.boards.length)
      await db
        .delete(schema.reviewBoards)
        .where(inArray(schema.reviewBoards.id, created.boards))
        .catch(() => {});
    if (created.proposals.length)
      await db
        .delete(schema.agentToolProposals)
        .where(inArray(schema.agentToolProposals.id, created.proposals))
        .catch(() => {});
    // The note tools as they were before the sweep.
    if (noteWriterSettings) {
      await db
        .delete(schema.agentToolSettings)
        .where(inArray(schema.agentToolSettings.name, noteWriters))
        .catch(() => {});
      if (noteWriterSettings.length)
        await db
          .insert(schema.agentToolSettings)
          .values(noteWriterSettings)
          .catch(() => {});
    }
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
    if (created.conversations.length)
      await db
        .delete(schema.directConversations)
        .where(inArray(schema.directConversations.id, created.conversations))
        .catch(() => {});
    if (created.events.length)
      await db
        .delete(schema.communityEvents)
        .where(inArray(schema.communityEvents.id, created.events))
        .catch(() => {});
    if (created.spaces.length) {
      await db
        .delete(schema.communityPosts)
        .where(inArray(schema.communityPosts.spaceId, created.spaces))
        .catch(() => {});
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, created.spaces))
        .catch(() => {});
    }
    for (const id of created.components) {
      await db
        .delete(schema.pageCommentThreads)
        .where(eq(schema.pageCommentThreads.component, `component:${id}`))
        .catch(() => {});
      await db
        .delete(schema.designTasks)
        .where(eq(schema.designTasks.target, `component:${id}`))
        .catch(() => {});
    }
    if (created.components.length)
      await db
        .delete(schema.siteComponents)
        .where(inArray(schema.siteComponents.id, created.components))
        .catch(() => {});
    if (created.media.length)
      await db
        .delete(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, created.media))
        .catch(() => {});
    await rm(mediaDir, { recursive: true, force: true });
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
      .delete(schema.shortLinks)
      .where(eq(schema.shortLinks.id, ids.link))
      .catch(() => {});
    await db
      .delete(schema.shortLinks)
      .where(
        inArray(schema.shortLinks.key, [herAffiliateCode, herAffiliateLink]),
      )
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
    // The hand-made entry, and what the real writers recorded.
    await db
      .delete(schema.auditLog)
      .where(
        or(
          eq(schema.auditLog.id, ids.audit),
          eq(schema.auditLog.targetId, person.email),
          users.length ? inArray(schema.auditLog.actorId, users) : undefined,
          users.length ? inArray(schema.auditLog.targetId, users) : undefined,
          created.orgs.length
            ? inArray(schema.auditLog.organizationId, created.orgs)
            : undefined,
          created.orgs.length
            ? inArray(schema.auditLog.targetId, created.orgs)
            : undefined,
        ),
      )
      .catch(() => {});
    await db
      .delete(schema.agentToolProposals)
      .where(eq(schema.agentToolProposals.id, ids.proposal))
      .catch(() => {});
    // And every call the sweep's accounts made, over MCP or as a tool.
    await mcpAnalytics.idle().catch(() => {});
    await db
      .delete(schema.agentToolCalls)
      .where(
        or(
          eq(schema.agentToolCalls.id, ids.toolCall),
          eq(schema.agentToolCalls.id, ids.sampleToolCall),
          users.length
            ? inArray(schema.agentToolCalls.userId, users)
            : undefined,
          users.length
            ? inArray(
                schema.agentToolCalls.callerKey,
                users.map((id) => `u:${id}`),
              )
            : undefined,
        ),
      )
      .catch(() => {});
    await db
      .delete(schema.mcpAnalyticsSettings)
      .where(eq(schema.mcpAnalyticsSettings.id, "mcp"))
      .catch(() => {});
    await db
      .delete(schema.automationRuns)
      .where(eq(schema.automationRuns.id, ids.automationRun))
      .catch(() => {});
    await db
      .delete(schema.automationFlows)
      .where(eq(schema.automationFlows.id, ids.flow))
      .catch(() => {});
    await db
      .delete(schema.agentJobSchedules)
      .where(eq(schema.agentJobSchedules.id, ids.agentJobSchedule))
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
        or(
          inArray(schema.subscribers.id, [
            ids.subscriber,
            `${ids.subscriber}_paywall`,
          ]),
          eq(schema.subscribers.email, checklistEmail),
        ),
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
