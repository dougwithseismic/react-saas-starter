import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  MediaBulkDeleteResult,
  MediaReplacePlan,
  MediaReplaceUsesResult,
  MediaRestored,
} from "@repo/contracts";
import {
  and,
  createDatabase,
  desc,
  eq,
  inArray,
  like,
  schema,
  sql,
} from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { mediaRewrite, rewriteText } from "../../src/modules/media/rewrite.js";
import { createMedia } from "../../src/modules/media/service.js";
import { diskStorage } from "../../src/modules/media/storage.js";
import { createPages } from "../../src/modules/pages/service.js";
import { createPageVersions } from "../../src/modules/pages/versions.js";

// PRD 131, the last open items of Replace everywhere: an editor opened
// before a replace is refused its save instead of putting the old file
// back, nothing reads as unpublished changes that wasn't, an old version
// restored later shows the file its files' uses went to, a place in a
// bucket keeps its width, and the preview says why it gave up.
const day = 24 * 60 * 60 * 1000;
const environment = (dir: string) =>
  readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: dir,
  });
type Sizes = { width: number; height: number; bytes: number }[];
/** Library rows without stored files, three days old. */
const filesIn = (
  db: ReturnType<typeof createDatabase>["db"],
  folder: string,
) => {
  let made = 0;
  return async (
    count: number,
    change: { renditions?: Sizes; revision?: string } = {},
  ) => {
    const values = Array.from({ length: count }, () => {
      made += 1;
      return {
        id: randomUUID().replaceAll("-", ""),
        kind: "image",
        filename: `replace-${made}.jpg`,
        mime: "image/jpeg",
        bytes: 10,
        revision: "00000000",
        folder,
        createdAt: new Date(Date.now() - 3 * day + made * 1000),
        ...change,
      };
    });
    await db.insert(schema.mediaAssets).values(values);
    return values.map((value) => value.id);
  };
};
const address = (id: string) => `/media/${id}/original.jpg`;
/** Waits until a query in this database is waiting for a lock. */
async function lockWaiter(pool: ReturnType<typeof createDatabase>["pool"]) {
  for (let tries = 0; tries < 400; tries += 1) {
    const { rows } = await pool.query(
      "select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
    );
    if (rows[0]?.waiting > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Nothing waited for a lock");
}
const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
const node = (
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
/** A page of pictures, or of one heading. */
const pictures = (...ids: string[]) => ({
  ROOT: node(
    "Page",
    {},
    null,
    ids.map((_, at) => `picture${at}`),
  ),
  ...Object.fromEntries(
    ids.map((id, at) => [
      `picture${at}`,
      node("Image", { src: address(id), alt: "" }, "ROOT"),
    ]),
  ),
});
const words = (text: string) => ({
  ROOT: node("Page", {}, null, ["title"]),
  title: node("Heading", { text, level: 1 }, "ROOT"),
});
const srcOf = (content: unknown, key: string) =>
  (content as Record<string, { props?: { src?: string } }>)[key]?.props?.src;

test("replace everywhere: an editor opened before it is refused its save, nothing reads as unpublished that wasn't, and a version restored later shows the file its files' uses went to", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "media-replace-"));
  const env = environment(dir);
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const folder = `Replace ${suffix}`;
  const files = filesIn(db, folder);
  const users: string[] = [];
  const answerIds: string[] = [];
  const pageIds: string[] = [];
  const componentIds: string[] = [];
  const editId = `edit-media-replace-${suffix}`;
  const topicId = `topic-media-replace-${suffix}`;
  const settings = await db.select().from(schema.siteSettings);

  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) =>
    app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  // biome-ignore lint/suspicious/noExplicitAny: the API's answers, read loosely.
  async function ok<T = any>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return (status === 204 ? null : await response.json()) as T;
  }
  /** A save from a copy that's out of date: refused, and why. */
  async function refused(response: Response) {
    assert.equal(response.status, 409, await response.clone().text());
    assert.equal((await response.json()).error.code, "CONFLICT");
  }
  const replace = async (from: string, to: string, cookie: string) =>
    ok<MediaReplaceUsesResult>(
      await call("POST", `/api/admin/media/${from}/uses/replace`, cookie, {
        with: to,
      }),
    );

  try {
    const signup = await auth.api.signUpEmail({
      body: {
        email: `replace-admin-${suffix}@example.com`,
        name: "replace-admin",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(signup.status, 200, await signup.clone().text());
    const adminId = (await signup.json()).user.id as string;
    users.push(adminId);
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, adminId));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, adminId));
    const cookie = signup.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert.ok(cookie);
    await db.delete(schema.siteSettings);
    await ok(
      await call("PUT", "/api/admin/site/languages", cookie, {
        defaultLanguage: "en",
        languages: ["fr", "de"],
      }),
    );

    // An answer with a picture, live in English and French, and in German
    // with a change that isn't published yet.
    const [was, now_] = (await files(2)) as [string, string];
    const picture = `![The team](${address(was)})`;
    const slug = `replace-${suffix}`;
    const answer = await ok(
      await call("POST", "/api/admin/answers", cookie, {
        question: `Does a replace ${suffix} reach an open editor?`,
        slug,
      }),
      201,
    );
    answerIds.push(answer.id);
    const answerPath = `/api/admin/answers/${answer.id}`;
    await ok(
      await call("PATCH", answerPath, cookie, {
        shortAnswer: "Yes. Whoever has it open is told to reload.",
        body: `## How\n\n${picture}\n\nSee [pricing](/pricing).`,
      }),
    );
    await ok(await call("POST", `${answerPath}/publish`, cookie));
    const translations = `${answerPath}/translations`;
    const questions = {
      fr: `Un remplacement ${suffix} atteint-il un éditeur ouvert ?`,
      de: `Erreicht ein Ersatz ${suffix} einen offenen Editor?`,
    };
    for (const [language, question] of Object.entries(questions)) {
      const draft = await ok(
        await call("POST", translations, cookie, { language }),
        201,
      );
      const edited = await ok(
        await call("PATCH", `${translations}/${language}`, cookie, {
          question,
          shortAnswer: `(${language}) Oui. Ja.`,
          body: `## ${language}\n\n${picture}\n\n[pricing](/pricing)`,
          baseUpdatedAt: draft.updatedAt,
        }),
      );
      await ok(
        await call("POST", `${translations}/${language}/publish`, cookie, {
          baseUpdatedAt: edited.updatedAt,
        }),
      );
    }
    const german = await ok(await call("GET", `${translations}/de`, cookie));
    await ok(
      await call("PATCH", `${translations}/de`, cookie, {
        shortAnswer: "(de) Ja, noch nicht veröffentlicht.",
        baseUpdatedAt: german.updatedAt,
      }),
    );
    const stateOf = async (base: string, language: string) => {
      const listed = await ok(await call("GET", base, cookie));
      const found = listed.translations.find(
        (item: { language: string }) => item.language === language,
      );
      return [found.status, found.hasUnpublishedChanges, found.outdated.length];
    };
    assert.deepEqual(await stateOf(translations, "fr"), [
      "published",
      false,
      0,
    ]);
    assert.deepEqual(await stateOf(translations, "de"), ["published", true, 0]);

    // A glossary term the same way.
    const term = await ok(
      await call("POST", "/api/admin/glossary", cookie, {
        name: `Replacement ${suffix}`,
        slug: `replacement-${suffix}`,
      }),
      201,
    );
    const termPath = `/api/admin/glossary/${term.id}`;
    await ok(
      await call("PATCH", termPath, cookie, {
        shortDefinition: `One file taking another's place everywhere ${suffix}.`,
        body: `## In short\n\n${picture}`,
      }),
    );
    await ok(await call("POST", `${termPath}/publish`, cookie));
    const termTranslations = `${termPath}/translations`;
    const termDraft = await ok(
      await call("POST", termTranslations, cookie, { language: "fr" }),
      201,
    );
    const termEdited = await ok(
      await call("PATCH", `${termTranslations}/fr`, cookie, {
        name: `Remplacement ${suffix}`,
        shortDefinition: `Un fichier qui prend la place d'un autre partout ${suffix}.`,
        body: `## En bref\n\n${picture}`,
        baseUpdatedAt: termDraft.updatedAt,
      }),
    );
    await ok(
      await call("POST", `${termTranslations}/fr/publish`, cookie, {
        baseUpdatedAt: termEdited.updatedAt,
      }),
    );
    assert.deepEqual(await stateOf(termTranslations, "fr"), [
      "published",
      false,
      0,
    ]);

    // A second answer with an agent's revision waiting that doesn't name
    // the file, and a page with an agent's edit waiting that doesn't.
    const revised = await ok(
      await call("POST", "/api/admin/answers", cookie, {
        question: `Does a waiting revision ${suffix} stay ready?`,
        slug: `replace-revised-${suffix}`,
      }),
      201,
    );
    answerIds.push(revised.id);
    await ok(
      await call("PATCH", `/api/admin/answers/${revised.id}`, cookie, {
        shortAnswer: "Yes, when it doesn't name the file.",
        body: `## Why\n\n${picture}`,
      }),
    );
    const revisedLive = await ok(
      await call("POST", `/api/admin/answers/${revised.id}/publish`, cookie),
    );
    await db
      .update(schema.answers)
      .set({
        agentRevision: {
          question: revisedLive.question,
          shortAnswer: "Yes, and here's why, without the picture.",
          body: "## Why\n\nBecause it was read against the answer as it stood.",
          topicIds: [],
          sources: [],
          note: "Tightened",
          baseUpdatedAt: revisedLive.updatedAt,
          draftedAt: new Date().toISOString(),
        },
      })
      .where(eq(schema.answers.id, revised.id));
    const page = await ok(
      await call("POST", "/api/admin/pages", cookie, {
        title: "Replace history",
        slug: `replace-history-${suffix}`,
      }),
      201,
    );
    pageIds.push(page.id);
    const pagePath = `/api/admin/pages/${page.id}`;
    // Three pictures: one replaced twice over, one that goes to the bin,
    // one deleted for good.
    const [first, second, third, binned, gone] = (await files(5)) as [
      string,
      string,
      string,
      string,
      string,
    ];
    await ok(
      await call("PATCH", pagePath, cookie, {
        content: pictures(first, binned, gone, was),
      }),
    );
    await ok(await call("POST", `${pagePath}/publish`, cookie));
    const versionsOf = async (path: string) =>
      (
        await ok<{ versions: { id: string; number: number }[] }>(
          await call("GET", `${path}/versions`, cookie),
        )
      ).versions;
    const [versionOne] = await versionsOf(pagePath);
    assert.equal(versionOne?.number, 1);
    const pageOpen = await ok(await call("GET", pagePath, cookie));
    assert.equal(pageOpen.hasUnpublishedChanges, false);
    await db.insert(schema.pageEdits).values({
      id: editId,
      pageId: page.id,
      status: "pending",
      note: "A better name",
      fields: [],
      baseUpdatedAt: new Date(pageOpen.updatedAt),
      userId: adminId,
    } as typeof schema.pageEdits.$inferInsert);

    // Everything above is open in an editor when the file is replaced.
    const open = {
      answer: await ok(await call("GET", answerPath, cookie)),
      french: await ok(await call("GET", `${translations}/fr`, cookie)),
      term: await ok(await call("GET", termPath, cookie)),
      termFrench: await ok(await call("GET", `${termTranslations}/fr`, cookie)),
    };
    const replaced = await replace(was, now_, cookie);
    assert.deepEqual(replaced.left, []);
    const changed = replaced.changed.map((usage) => usage.title);
    for (const title of [
      answer.question,
      `${questions.fr} (fr)`,
      `${questions.de} (de)`,
      revisedLive.question,
      "Replace history",
    ])
      assert.ok(changed.includes(title), `${title} in ${changed.join(", ")}`);
    assert.ok(changed.some((title) => title.includes("(glossary)")));
    assert.ok(changed.some((title) => title.includes("(glossary, fr)")));

    // Each of them is refused its save: it would put the old file back.
    await refused(
      await call("PATCH", answerPath, cookie, {
        body: open.answer.body,
        baseUpdatedAt: open.answer.updatedAt,
      }),
    );
    await refused(
      await call("PATCH", `${translations}/fr`, cookie, {
        body: open.french.body,
        baseUpdatedAt: open.french.updatedAt,
      }),
    );
    await refused(
      await call("PATCH", termPath, cookie, {
        body: open.term.body,
        baseUpdatedAt: open.term.updatedAt,
      }),
    );
    await refused(
      await call("PATCH", `${termTranslations}/fr`, cookie, {
        body: open.termFrench.body,
        baseUpdatedAt: open.termFrench.updatedAt,
      }),
    );
    await refused(
      await call("PATCH", pagePath, cookie, {
        content: pageOpen.content,
        baseUpdatedAt: pageOpen.updatedAt,
      }),
    );
    // Nothing was put back, live or in a draft.
    const answerNow = await ok(await call("GET", answerPath, cookie));
    assert.ok(answerNow.body.includes(address(now_)));
    assert.ok(!answerNow.body.includes(was));
    assert.ok(
      (
        await ok(await call("GET", `/api/answers/${slug}?language=fr`))
      ).answer.body.includes(address(now_)),
    );
    // The answer was live before and is live now: the day it was first
    // published doesn't move, the day it last changed does.
    assert.equal(answerNow.publishedAt, open.answer.publishedAt);
    assert.ok(new Date(answerNow.updatedAt) > new Date(open.answer.updatedAt));
    // A translation that matched what was live still does, and one with a
    // change waiting still has it. Neither reads as behind the original.
    assert.deepEqual(await stateOf(translations, "fr"), [
      "published",
      false,
      0,
    ]);
    assert.deepEqual(await stateOf(translations, "de"), ["published", true, 0]);
    assert.deepEqual(await stateOf(termTranslations, "fr"), [
      "published",
      false,
      0,
    ]);
    const frenchNow = await ok(await call("GET", `${translations}/fr`, cookie));
    assert.equal(frenchNow.publishedAt, frenchNow.updatedAt);
    assert.ok(new Date(frenchNow.updatedAt) > new Date(open.french.updatedAt));
    const pageNow = await ok(await call("GET", pagePath, cookie));
    assert.equal(pageNow.status, "published");
    assert.equal(pageNow.hasUnpublishedChanges, false);
    assert.equal(srcOf(pageNow.content, "picture3"), address(now_));
    // Reloaded, the save goes through.
    await ok(
      await call("PATCH", answerPath, cookie, {
        shortAnswer: "Yes. Whoever had it open reloads first.",
        baseUpdatedAt: answerNow.updatedAt,
      }),
    );
    await ok(
      await call("PATCH", `${translations}/fr`, cookie, {
        shortAnswer: "(fr) Oui, après avoir rechargé.",
        baseUpdatedAt: frenchNow.updatedAt,
      }),
    );
    // The agent's revision and the agent's page edit were read against
    // rows that have since counted as saved, and neither names the file:
    // both are as ready as they were.
    const [revisedRow] = await db
      .select()
      .from(schema.answers)
      .where(eq(schema.answers.id, revised.id));
    assert.ok(revisedRow?.body.includes(address(now_)));
    assert.equal(
      new Date(revisedRow?.agentRevision?.baseUpdatedAt ?? 0).getTime(),
      revisedRow?.updatedAt.getTime(),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/answers/${revised.id}/revision/publish`,
        cookie,
      ),
    );
    const [edit] = await db
      .select()
      .from(schema.pageEdits)
      .where(eq(schema.pageEdits.id, editId));
    assert.equal(
      edit?.baseUpdatedAt.getTime(),
      new Date(pageNow.updatedAt).getTime(),
    );
    await db.delete(schema.pageEdits).where(eq(schema.pageEdits.id, editId));

    // History. The page's first version holds `first`. It's replaced with
    // `second` while the page uses it, the page moves on, and `second` is
    // replaced with `third`.
    await replace(first, second, cookie);
    assert.equal(
      srcOf(
        (await ok(await call("GET", pagePath, cookie))).content,
        "picture0",
      ),
      address(second),
    );
    await ok(
      await call("PATCH", pagePath, cookie, { content: words("Later") }),
    );
    await ok(await call("POST", `${pagePath}/publish`, cookie));
    const chained = await replace(second, third, cookie);
    assert.deepEqual(chained.changed, []);
    // One of its other pictures goes to the bin, and one for good.
    const binning = await ok<MediaBulkDeleteResult>(
      await call("POST", "/api/admin/media/bulk/delete", cookie, {
        ids: [binned],
      }),
    );
    assert.deepEqual(binning.deleted, [binned]);
    await ok(await call("DELETE", `/api/admin/media/${gone}`, cookie), 204);

    // The history says so before anything is restored: the version shows
    // two of its files as they were, and a restore keeps what replaced them.
    assert.equal(
      (
        await ok(
          await call("GET", `${pagePath}/versions/${versionOne?.id}`, cookie),
        )
      ).replacedSince,
      2,
    );

    // Restoring the first version: the picture is the one its uses ended
    // up on, the binned file is back, and the deleted one is said.
    const draft = await ok(await call("GET", pagePath, cookie));
    const restored = await ok(
      await call(
        "POST",
        `${pagePath}/versions/${versionOne?.id}/restore`,
        cookie,
        { baseUpdatedAt: draft.updatedAt },
      ),
    );
    assert.equal(srcOf(restored.content, "picture0"), address(third));
    assert.equal(srcOf(restored.content, "picture1"), address(binned));
    assert.equal(srcOf(restored.content, "picture2"), address(gone));
    assert.equal(srcOf(restored.content, "picture3"), address(now_));
    const media = restored.media as MediaRestored;
    assert.deepEqual(
      media.replaced.map((file) => [file.from, file.to]).sort(),
      [
        [first, third],
        [was, now_],
      ].sort(),
    );
    assert.ok(
      media.replaced.every((file) => /^replace-\d+\.jpg$/.test(file.filename)),
    );
    assert.deepEqual(
      media.unbinned.map((file) => file.id),
      [binned],
    );
    assert.deepEqual(media.missing, [address(gone)]);
    const [back] = await db
      .select()
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, binned));
    assert.equal(back?.deletedAt, null);
    // The history itself is as it was: only the draft was written.
    const [kept] = await db
      .select()
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.id, versionOne?.id ?? ""));
    assert.equal(srcOf(kept?.snapshot.content, "picture0"), address(first));
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "page.version_restored"),
          eq(schema.auditLog.targetId, page.id),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    assert.deepEqual(
      [
        (audited?.details as Record<string, unknown>)?.mediaReplaced,
        (audited?.details as Record<string, unknown>)?.mediaMissing,
        (audited?.details as Record<string, unknown>)?.mediaUnbinned,
      ],
      [2, 1, [binned]],
    );

    // A file put back on a page after it was replaced was put there on
    // purpose: a version made since keeps it.
    await ok(
      await call("PATCH", pagePath, cookie, { content: pictures(first) }),
    );
    await ok(await call("POST", `${pagePath}/publish`, cookie));
    const [versionThree] = await versionsOf(pagePath);
    await ok(await call("PATCH", pagePath, cookie, { content: words("On") }));
    const again = await ok(
      await call(
        "POST",
        `${pagePath}/versions/${versionThree?.id}/restore`,
        cookie,
        {},
      ),
    );
    assert.equal(srcOf(again.content, "picture0"), address(first));
    assert.deepEqual(again.media, { replaced: [], unbinned: [], missing: [] });

    // A component's versions are restored the same way, and its editor is
    // refused a save from before the replace.
    const [inCard, inCardNow] = (await files(2)) as [string, string];
    const card = (id: string, label: string) => ({
      ROOT: node("Page", {}, null, ["card"]),
      card: node("Stack", {}, "ROOT", ["picture", "title"]),
      picture: node("Image", { src: address(id), alt: "" }, "card"),
      title: node("Text", { text: label, tag: "h3" }, "card"),
    });
    const component = await ok(
      await call("POST", "/api/admin/components", cookie, {
        name: `Replace card ${suffix}`,
        tree: card(inCard, "Starter"),
        props: [],
      }),
      201,
    );
    componentIds.push(component.id);
    const componentPath = `/api/admin/components/${component.id}`;
    const live = await ok(
      await call("POST", `${componentPath}/publish`, cookie),
    );
    assert.equal(live.hasUnpublishedChanges, false);
    await replace(inCard, inCardNow, cookie);
    await refused(
      await call("PATCH", componentPath, cookie, {
        name: `Replace card ${suffix} again`,
        baseUpdatedAt: live.updatedAt,
      }),
    );
    const componentNow = await ok(await call("GET", componentPath, cookie));
    assert.equal(componentNow.hasUnpublishedChanges, false);
    assert.equal(srcOf(componentNow.tree, "picture"), address(inCardNow));
    await ok(
      await call("PATCH", componentPath, cookie, {
        tree: card(inCardNow, "Pro"),
        baseUpdatedAt: componentNow.updatedAt,
      }),
    );
    await ok(await call("POST", `${componentPath}/publish`, cookie));
    const componentVersions = await versionsOf(componentPath);
    const oldCard = await ok(
      await call(
        "POST",
        `${componentPath}/versions/${componentVersions.at(-1)?.id}/restore`,
        cookie,
      ),
    );
    assert.equal(srcOf(oldCard.tree, "picture"), address(inCardNow));
    assert.equal(
      (oldCard.tree.title as { props: { text: string } }).props.text,
      "Starter",
    );
    assert.deepEqual(
      (oldCard.media as MediaRestored).replaced.map((file) => [
        file.from,
        file.to,
      ]),
      [[inCard, inCardNow]],
    );

    // A version that holds an instance of a component deleted since gets
    // that component's kept copy as plain layers when it's restored. A
    // replace rewrites that copy too, though it's no place a file shows,
    // and what the layers hold is read from the draft as saved.
    const [inGone, inGoneNow, lostInGone] = (await files(3)) as [
      string,
      string,
      string,
    ];
    const goneCard = await ok(
      await call("POST", "/api/admin/components", cookie, {
        name: `Gone card ${suffix}`,
        tree: {
          ROOT: node("Page", {}, null, ["card"]),
          card: node("Stack", {}, "ROOT", ["picture", "other"]),
          picture: node("Image", { src: address(inGone), alt: "" }, "card"),
          other: node("Image", { src: address(lostInGone), alt: "" }, "card"),
        },
        props: [],
      }),
      201,
    );
    componentIds.push(goneCard.id);
    await ok(
      await call(
        "POST",
        `/api/admin/components/${goneCard.id}/publish`,
        cookie,
      ),
    );
    const holder = await ok(
      await call("POST", "/api/admin/pages", cookie, {
        title: "Holds a card",
        slug: `replace-holder-${suffix}`,
      }),
      201,
    );
    pageIds.push(holder.id);
    const holderPath = `/api/admin/pages/${holder.id}`;
    await ok(
      await call("PATCH", holderPath, cookie, {
        content: {
          ROOT: node("Page", {}, null, ["inst"]),
          inst: node(
            "ComponentInstance",
            {
              component: goneCard.id,
              variant: null,
              values: {},
              overrides: [],
            },
            "ROOT",
          ),
        },
      }),
    );
    await ok(await call("POST", `${holderPath}/publish`, cookie));
    const [withInstance] = await versionsOf(holderPath);
    await ok(
      await call("DELETE", `/api/admin/components/${goneCard.id}`, cookie),
    );
    await ok(
      await call("PATCH", holderPath, cookie, {
        content: words("Without the card"),
      }),
    );
    await ok(await call("POST", `${holderPath}/publish`, cookie));
    // Nothing uses the two files now (a deleted component isn't a use):
    // one is replaced, with no place to list, and the other deleted.
    assert.deepEqual((await replace(inGone, inGoneNow, cookie)).changed, []);
    await ok(
      await call("DELETE", `/api/admin/media/${lostInGone}`, cookie),
      204,
    );
    const holding = await ok(
      await call(
        "POST",
        `${holderPath}/versions/${withInstance?.id}/restore`,
        cookie,
        {},
      ),
    );
    const layers = JSON.stringify(holding.content);
    assert.ok(
      layers.includes(address(inGoneNow)),
      "the deleted component's copy went through the replace",
    );
    assert.ok(!layers.includes(inGone), "and the first file isn't back");
    assert.deepEqual((holding.media as MediaRestored).missing, [
      address(lostInGone),
    ]);

    // A replace under way when a version is restored. The restore waits
    // for it, then reads what it recorded: a component's restore has no
    // base to be refused by, so without the wait it would save the first
    // file after the replace had passed the component. (The replace is
    // held here at a topic's row, which it reaches after the components.)
    const [early, earlyNow] = (await files(2)) as [string, string];
    const lateCard = await ok(
      await call("POST", "/api/admin/components", cookie, {
        name: `Late card ${suffix}`,
        tree: card(early, "Then"),
        props: [],
      }),
      201,
    );
    componentIds.push(lateCard.id);
    const latePath = `/api/admin/components/${lateCard.id}`;
    const lateLive = await ok(
      await call("POST", `${latePath}/publish`, cookie),
    );
    await ok(
      await call("PATCH", latePath, cookie, {
        tree: card(now_, "Now"),
        baseUpdatedAt: lateLive.updatedAt,
      }),
    );
    await ok(await call("POST", `${latePath}/publish`, cookie));
    const lateFirst = (await versionsOf(latePath)).at(-1);
    await db.insert(schema.topics).values({
      id: topicId,
      slug: topicId,
      name: "Holds a replace up",
      description: `![](${address(early)})`,
    });
    const holdingUp = await pool.connect();
    let restoring: Promise<Response>;
    let replacing: Promise<MediaReplaceUsesResult>;
    try {
      await holdingUp.query("begin");
      await holdingUp.query("select id from topics where id = $1 for update", [
        topicId,
      ]);
      replacing = replace(early, earlyNow, cookie);
      await lockWaiter(pool);
      let answered = false;
      restoring = Promise.resolve(
        call("POST", `${latePath}/versions/${lateFirst?.id}/restore`, cookie),
      ).then((response) => {
        answered = true;
        return response;
      });
      await pause(500);
      assert.equal(answered, false, "the restore waits for the replace");
    } finally {
      await holdingUp.query("rollback");
      holdingUp.release();
    }
    await replacing;
    const late = await ok(await restoring);
    assert.equal(srcOf(late.tree, "picture"), address(earlyNow));
    assert.deepEqual(
      (late.media as MediaRestored).replaced.map((file) => [
        file.from,
        file.to,
      ]),
      [[early, earlyNow]],
    );

    // The preview waits two seconds for a row someone is saving, then says
    // so. Nothing is held or changed.
    const [locked, lockedTo] = (await files(2)) as [string, string];
    await ok(
      await call("PATCH", pagePath, cookie, { content: pictures(locked) }),
    );
    const saving = await pool.connect();
    try {
      await saving.query("begin");
      await saving.query("select id from pages where id = $1 for update", [
        page.id,
      ]);
      const began = Date.now();
      const waited = await call(
        "GET",
        `/api/admin/media/${locked}/uses/replace?with=${lockedTo}`,
        cookie,
      );
      assert.equal(waited.status, 409, await waited.clone().text());
      const error = (await waited.json()).error;
      assert.equal(error.code, "CONFLICT");
      assert.match(error.message, /being saved just now/);
      assert.ok(Date.now() - began >= 1900, "it waited for the save");
      assert.ok(Date.now() - began < 8000, "and not for long");
    } finally {
      await saving.query("rollback");
      saving.release();
    }
    // Once the save has gone through, the same preview answers.
    const plan = await ok<MediaReplacePlan>(
      await call(
        "GET",
        `/api/admin/media/${locked}/uses/replace?with=${lockedTo}`,
        cookie,
      ),
    );
    assert.deepEqual(
      plan.rewritten.map((usage) => usage.title),
      ["Replace history"],
    );
    assert.equal(
      srcOf(
        (await ok(await call("GET", pagePath, cookie))).content,
        "picture0",
      ),
      address(locked),
    );
    // A preview leaves no record behind for a later restore to follow.
    assert.deepEqual(
      await db
        .select()
        .from(schema.mediaReplacements)
        .where(eq(schema.mediaReplacements.fromId, locked)),
      [],
    );
  } finally {
    await db.delete(schema.pageEdits).where(eq(schema.pageEdits.id, editId));
    await db.delete(schema.topics).where(eq(schema.topics.id, topicId));
    if (componentIds.length)
      await db
        .delete(schema.siteComponents)
        .where(inArray(schema.siteComponents.id, componentIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (answerIds.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.id, answerIds));
    await db
      .delete(schema.glossaryTerms)
      .where(like(schema.glossaryTerms.slug, `%${suffix}%`));
    const mine = await db
      .select({ id: schema.mediaAssets.id })
      .from(schema.mediaAssets)
      .where(eq(schema.mediaAssets.folder, folder));
    await db
      .delete(schema.mediaReplacements)
      .where(
        inArray(
          schema.mediaReplacements.createdBy,
          users.length ? users : [""],
        ),
      );
    if (mine.length)
      await db.delete(schema.mediaAssets).where(
        inArray(
          schema.mediaAssets.id,
          mine.map((row) => row.id),
        ),
      );
    await db
      .delete(schema.mediaRemovals)
      .where(like(schema.mediaRemovals.key, "%/00000000/original.jpg"));
    await db.delete(schema.siteSettings);
    if (settings.length) await db.insert(schema.siteSettings).values(settings);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});

test("replace everywhere: a place in a bucket keeps its width, a slow preview says so, a place that changes in part is named for itself, and a row saved with another moves that row's date", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "media-replace-service-"));
  const env = environment(dir);
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const folder = `Replace service ${suffix}`;
  const files = filesIn(db, folder);
  const base = { storage: diskStorage(dir), secret: env.BETTER_AUTH_SECRET };
  const media = createMedia(db, { ...base, usageCacheMs: 0 });
  const id = (name: string) => `${name}-media-replace-${suffix}`;
  const pageIds = [id("sizes"), id("code"), id("tested"), id("restored")];
  const titles = (usages: { title: string }[]) =>
    usages.map((usage) => usage.title).sort();
  const status = (code: number, message: RegExp) => (error: unknown) =>
    (error as { status?: number }).status === code &&
    message.test((error as Error).message);
  const pageOf = async (pageId: string) =>
    (
      await db.select().from(schema.pages).where(eq(schema.pages.id, pageId))
    )[0];

  try {
    // A place in a bucket: the same width where the other file has it,
    // the nearest it has where it doesn't, in a page's head code and in
    // prose. Postgres writes what the restore's own rewrite would.
    const [wide] = (await files(1)) as [string];
    const [sized] = (await files(1, {
      revision: "0a1b2c3d",
      renditions: [
        { width: 320, height: 240, bytes: 10 },
        { width: 640, height: 480, bytes: 20 },
        { width: 1280, height: 960, bytes: 30 },
      ],
    })) as [string];
    const cdn = "https://cdn.example.com";
    const head = [320, 640, 960, 1280, 1920]
      .map((width) => `${cdn}/${wide}/00000000/${width}.webp ${width}w`)
      .join(", ");
    const prose = `![Team](${cdn}/${wide}/00000000/1280.webp) then ${cdn}/${wide}/00000000/200.webp, ${cdn}/${wide}/00000000/original.jpg, /media/${wide}/960.webp?v=00000000 and /media/${wide}/original.jpg.`;
    await db.insert(schema.pages).values({
      id: pageIds[0] as string,
      slug: id("sizes"),
      title: "Sizes",
      content: { ROOT: { props: {} } },
      headCode: `<link rel="preload" imagesrcset="${head}">`,
    });
    await db.insert(schema.topics).values({
      id: id("topic"),
      slug: id("topic"),
      name: "Sizes in prose",
      description: prose,
    });
    await media.replaceUses(wide, sized);
    const key = (width: number) => `${cdn}/${sized}/0a1b2c3d/${width}.webp`;
    assert.equal(
      (await pageOf(pageIds[0] as string))?.headCode,
      `<link rel="preload" imagesrcset="${key(320)} 320w, ${key(640)} 640w, ${key(640)} 960w, ${key(1280)} 1280w, ${key(1280)} 1920w">`,
    );
    const [topic] = await db
      .select()
      .from(schema.topics)
      .where(eq(schema.topics.id, id("topic")));
    assert.equal(
      topic?.description,
      `![Team](${key(1280)}) then ${key(320)}, ${key(1280)}, /media/${sized}/960.webp and /media/${sized}/original.jpg.`,
    );
    assert.equal(
      topic?.description,
      rewriteText(
        prose,
        mediaRewrite(wide, {
          id: sized,
          revision: "0a1b2c3d",
          original: "original.jpg",
          widths: [320, 640, 1280],
          video: false,
        }).pairs,
      ),
    );

    // The preview's own time: a statement that runs out of it says that,
    // not that something is being saved. (Here the statement is the write
    // of a page whose row another connection holds, with longer to wait
    // for the row than the statement has.)
    const [slow, slowTo] = (await files(2)) as [string, string];
    await db
      .update(schema.pages)
      .set({ content: { ROOT: { props: { src: address(slow) } } } })
      .where(eq(schema.pages.id, pageIds[0] as string));
    const impatient = createMedia(db, {
      ...base,
      usageCacheMs: 0,
      previewTimeouts: { lockMs: 20_000, statementMs: 400 },
    });
    const quick = createMedia(db, {
      ...base,
      usageCacheMs: 0,
      previewTimeouts: { lockMs: 300, statementMs: 20_000 },
    });
    const saving = await pool.connect();
    try {
      await saving.query("begin");
      await saving.query("select id from pages where id = $1 for update", [
        pageIds[0],
      ]);
      await assert.rejects(
        impatient.replacePlan(slow, slowTo),
        status(409, /took too long/),
      );
      await assert.rejects(
        quick.replacePlan(slow, slowTo),
        status(409, /being saved just now/),
      );
    } finally {
      await saving.query("rollback");
      saving.release();
    }
    assert.deepEqual(
      titles((await media.replacePlan(slow, slowTo)).rewritten),
      ["Sizes"],
    );

    // A place that changes in part is named for itself. An answer's
    // translation, and a test's variant, each keep a second mention the
    // write doesn't make (a file name a bucket never holds).
    const [part, partTo] = (await files(2)) as [string, string];
    const loose = `${part}/00000000/notes.txt`;
    await db.insert(schema.answers).values({
      id: id("answer"),
      slug: id("answer"),
      question: "In part?",
      body: `![](${address(part)})`,
    });
    await db.insert(schema.answerTranslations).values({
      answerId: id("answer"),
      language: "fr",
      question: "En partie ?",
      body: `![](${address(part)}) et ${loose}`,
      source: { question: "In part?", shortAnswer: "", body: "" },
    });
    await db.insert(schema.pages).values({
      id: pageIds[2] as string,
      slug: id("tested"),
      title: "Tested",
      content: { ROOT: { props: {} } },
    });
    await db.insert(schema.experiments).values({
      id: id("test"),
      name: "Picture test",
      kind: "page",
      status: "draft",
      allocation: "split",
      goal: {},
      pageId: pageIds[2] as string,
    } as typeof schema.experiments.$inferInsert);
    await db.insert(schema.experimentVariants).values({
      id: id("variant"),
      experimentId: id("test"),
      key: "b",
      name: "B",
      weight: 50,
      position: 1,
      content: { ROOT: { props: { src: address(part), note: loose } } },
    });
    const partly = await media.replacePlan(part, partTo);
    assert.deepEqual(titles(partly.rewritten), [
      "En partie ? (fr)",
      "In part?",
      "Tested",
    ]);
    // Not under the answer, and not as "An answer's translation" or "A
    // test's variant".
    assert.deepEqual(titles(partly.manual), ["En partie ? (fr)", "Tested"]);
    const done = await media.replaceUses(part, partTo);
    assert.deepEqual(titles(done.changed), titles(partly.rewritten));
    assert.deepEqual(titles(done.left), titles(partly.manual));

    // A file a page's own head code keeps, by a name that isn't written,
    // and that the page's translation shows: the translation changes, and
    // the head code is what's left. It used to read the other way round.
    const [coded, codedTo] = (await files(2)) as [string, string];
    await db.insert(schema.pages).values({
      id: pageIds[1] as string,
      slug: id("code"),
      title: "Coded",
      content: { ROOT: { props: {} } },
      headCode: `<!-- ${coded}/00000000/notes.txt -->`,
    });
    await db.insert(schema.pageTranslations).values({
      pageId: pageIds[1] as string,
      language: "fr",
      title: "Codé",
      content: { ROOT: { props: { src: address(coded) } } },
    });
    const split = await media.replacePlan(coded, codedTo);
    assert.deepEqual(
      split.rewritten.map((usage) => [usage.title, usage.id]),
      [["Coded", pageIds[1]]],
    );
    assert.deepEqual(
      split.manual.map((usage) => [usage.title, usage.id]),
      [["Coded: custom code", `${pageIds[1]}:code`]],
    );
    const codedBefore = await pageOf(pageIds[1] as string);
    await media.replaceUses(coded, codedTo);
    // The page's own row wasn't written, so it doesn't count as saved.
    assert.deepEqual(
      (await pageOf(pageIds[1] as string))?.updatedAt,
      codedBefore?.updatedAt,
    );

    // A product's variant is saved with its product, and a course's module
    // with its course: the product's and the course's dates move, so their
    // editors are refused a save from before.
    const [shown, shownTo] = (await files(2)) as [string, string];
    const long = new Date(Date.now() - 30 * day);
    await db.insert(schema.storeProducts).values({
      id: id("product"),
      slug: id("product"),
      title: "Mug",
      status: "active",
      publishedAt: long,
      updatedAt: long,
    } as typeof schema.storeProducts.$inferInsert);
    await db.insert(schema.storeVariants).values({
      id: id("variant-of-product"),
      productId: id("product"),
      title: "Blue",
      price: 1200,
      image: address(shown),
    } as typeof schema.storeVariants.$inferInsert);
    await db.insert(schema.courses).values({
      id: id("course"),
      slug: id("course"),
      title: "Pottery",
      updatedAt: long,
    } as typeof schema.courses.$inferInsert);
    await db.insert(schema.courseModules).values({
      id: id("module"),
      courseId: id("course"),
      title: `Glazing, see ${address(shown)}`,
    });
    const actorId = id("user");
    await db.insert(schema.user).values({
      id: actorId,
      name: "Replacer",
      email: `replacer-${suffix}@example.com`,
    } as typeof schema.user.$inferInsert);
    await media.replaceUses(shown, shownTo, actorId);
    const [product] = await db
      .select()
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.id, id("product")));
    assert.ok((product?.updatedAt.getTime() ?? 0) > long.getTime());
    assert.equal(product?.updatedBy, actorId);
    // The day it first went on sale is its own.
    assert.equal(product?.publishedAt?.getTime(), long.getTime());
    const [course] = await db
      .select()
      .from(schema.courses)
      .where(eq(schema.courses.id, id("course")));
    assert.ok((course?.updatedAt.getTime() ?? 0) > long.getTime());
    assert.equal(course?.updatedBy, actorId);
    // Each replace is kept, with who made it.
    const [record] = await db
      .select()
      .from(schema.mediaReplacements)
      .where(eq(schema.mediaReplacements.fromId, shown));
    assert.deepEqual([record?.toId, record?.createdBy], [shownTo, actorId]);

    // A product's own save takes the product, then its variants. A
    // replace that reaches the variant takes them in that order too, so
    // the save isn't kept waiting by a replace that holds what it wants
    // next (and the two never wait on each other).
    const [shownNext] = (await files(1)) as [string];
    const selling = await pool.connect();
    try {
      await selling.query("begin");
      await selling.query(
        "select id from store_products where id = $1 for no key update",
        [id("product")],
      );
      const replacing = media.replaceUses(shownTo, shownNext, actorId);
      await lockWaiter(pool);
      const wrote = await Promise.race([
        selling
          .query("update store_variants set sku = 'blue-1' where id = $1", [
            id("variant-of-product"),
          ])
          .then(() => "written"),
        pause(700).then(() => "kept waiting"),
      ]);
      assert.equal(wrote, "written");
      await selling.query("commit");
      await replacing;
    } finally {
      await selling.query("rollback").catch(() => undefined);
      selling.release();
    }
    const [variant] = await db
      .select()
      .from(schema.storeVariants)
      .where(eq(schema.storeVariants.id, id("variant-of-product")));
    assert.deepEqual(
      [variant?.image, variant?.sku],
      [address(shownNext), "blue-1"],
    );

    // Two saves that each hold a row the other wants: Postgres undoes
    // one, and when that's the replace it says what a preview says of a
    // save in its way, rather than failing. Nothing was changed.
    const [knot, knotTo] = (await files(2)) as [string, string];
    await db
      .update(schema.pages)
      .set({ content: { ROOT: { props: { src: address(knot) } } } })
      .where(eq(schema.pages.id, pageIds[0] as string));
    await db
      .update(schema.topics)
      .set({ description: `![](${address(knot)})` })
      .where(eq(schema.topics.id, id("topic")));
    const other = await pool.connect();
    try {
      await other.query("begin");
      // Long enough that the replace is the one undone.
      await other.query("set local deadlock_timeout = '30s'");
      await other.query("select id from topics where id = $1 for update", [
        id("topic"),
      ]);
      const replacing = media.replaceUses(knot, knotTo).then(
        () => null,
        (error: unknown) => error,
      );
      await lockWaiter(pool);
      const wanting = other.query(
        "select id from pages where id = $1 for update",
        [pageIds[0]],
      );
      const refused = await replacing;
      assert.ok(
        status(409, /being saved just now/)(refused),
        `a deadlock is a save in the way: ${String(refused)}`,
      );
      await wanting;
    } finally {
      await other.query("rollback");
      other.release();
    }
    assert.deepEqual((await pageOf(pageIds[0] as string))?.content, {
      ROOT: { props: { src: address(knot) } },
    });
    assert.deepEqual(
      await db
        .select()
        .from(schema.mediaReplacements)
        .where(eq(schema.mediaReplacements.fromId, knot)),
      [],
    );

    // A version published while a replace is under way. Its save held the
    // page's row, so the replace waited; the version it kept holds the
    // first file and is dated after the replace began. The replacement is
    // dated when it's recorded, after the rows are written, so restoring
    // that version still goes through it.
    const [racing, racingTo] = (await files(2)) as [string, string];
    await db
      .update(schema.pages)
      .set({ content: { ROOT: { props: { src: address(racing) } } } })
      .where(eq(schema.pages.id, pageIds[0] as string));
    const publishing = await pool.connect();
    let publishedAt = new Date();
    try {
      await publishing.query("begin");
      await publishing.query("select id from pages where id = $1 for update", [
        pageIds[0],
      ]);
      const replacing = media.replaceUses(racing, racingTo);
      await lockWaiter(pool);
      publishedAt = new Date();
      await pause(20);
      await publishing.query("commit");
      await replacing;
    } finally {
      await publishing.query("rollback").catch(() => undefined);
      publishing.release();
    }
    assert.deepEqual(
      (await media.restoredWith({ src: address(racing) }, publishedAt)).value,
      { src: address(racingTo) },
    );

    // A restore is one step. If a file its draft uses can't be brought
    // back from the bin, the draft isn't saved either: it never answers
    // with an error for a restore that happened.
    const [inBin] = (await files(1)) as [string];
    await db
      .update(schema.mediaAssets)
      .set({ deletedAt: new Date() })
      .where(eq(schema.mediaAssets.id, inBin));
    await db.insert(schema.pages).values({
      id: pageIds[3] as string,
      slug: id("restored"),
      title: "Now",
      content: words("Now"),
    });
    await db.insert(schema.pageVersions).values({
      id: id("version"),
      pageId: pageIds[3] as string,
      number: 1,
      slug: id("restored"),
      snapshot: { title: "Then", description: "", content: pictures(inBin) },
      changes: { added: 0, changed: 0, removed: 0, moved: 0, fields: [] },
      publishedBy: null,
      createdAt: new Date(Date.now() - 60_000),
    } as typeof schema.pageVersions.$inferInsert);
    const pagesService = createPages(db);
    const failing = createPageVersions(db, pagesService, {
      media: {
        ...media,
        unbin: async () => {
          throw new Error("The bin can't be read");
        },
      },
    });
    await assert.rejects(
      failing.restore(actorId, pageIds[3] as string, id("version"), {}),
      /bin can't be read/,
    );
    assert.equal((await pageOf(pageIds[3] as string))?.title, "Now");
    const restoredPage = await createPageVersions(db, pagesService, {
      media,
    }).restore(actorId, pageIds[3] as string, id("version"), {});
    assert.equal(restoredPage.title, "Then");
    assert.deepEqual(
      restoredPage.media?.unbinned.map((file) => file.id),
      [inBin],
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.mediaAssets)
          .where(eq(schema.mediaAssets.id, inBin))
      )[0]?.deletedAt,
      null,
    );

    // A chain that comes back round ends where the last replace left it,
    // and a restore follows it no further.
    const [round, roundTo] = (await files(2)) as [string, string];
    const before = new Date(Date.now() - 1000);
    await media.replaceUses(round, roundTo);
    await media.replaceUses(roundTo, round);
    const kept = { src: address(round), other: address(roundTo) };
    assert.deepEqual((await media.restoredWith(kept, before)).value, {
      src: address(round),
      other: address(round),
    });
    // Two files at once that swap ends: neither is taken for the other.
    const [left, right, leftTo] = (await files(3)) as [string, string, string];
    await db.insert(schema.mediaReplacements).values([
      {
        id: randomUUID(),
        fromId: right,
        toId: leftTo,
        createdAt: new Date(Date.now() - 500),
      },
      {
        id: randomUUID(),
        fromId: left,
        toId: right,
        createdAt: new Date(Date.now() - 250),
      },
    ]);
    const both = await media.restoredWith(
      { a: address(left), b: address(right) },
      before,
    );
    assert.deepEqual(both.value, { a: address(right), b: address(leftTo) });
    assert.equal(both.replaced.length, 2);
    // A replacement that has itself been deleted is no place to send it.
    const [orphan, orphanTo] = (await files(2)) as [string, string];
    await media.replaceUses(orphan, orphanTo);
    await db
      .delete(schema.mediaAssets)
      .where(eq(schema.mediaAssets.id, orphanTo));
    const lost = await media.restoredWith({ src: address(orphan) }, before);
    assert.deepEqual(lost.value, { src: address(orphan) });
    assert.deepEqual([lost.replaced, lost.missing], [[], []]);
    // Content that names no file costs nothing and comes back as it was.
    const plain = { title: "Hello" };
    assert.equal((await media.restoredWith(plain, before)).value, plain);
  } finally {
    await db.delete(schema.courses).where(eq(schema.courses.id, id("course")));
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, id("product")));
    await db
      .delete(schema.experiments)
      .where(eq(schema.experiments.id, id("test")));
    await db.delete(schema.answers).where(eq(schema.answers.id, id("answer")));
    await db.delete(schema.topics).where(eq(schema.topics.id, id("topic")));
    await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    const mine = (
      await db
        .select({ id: schema.mediaAssets.id })
        .from(schema.mediaAssets)
        .where(eq(schema.mediaAssets.folder, folder))
    ).map((row) => row.id);
    // Rows whose file this test deleted are found by the other end.
    if (mine.length)
      await db
        .delete(schema.mediaReplacements)
        .where(
          sql`${schema.mediaReplacements.fromId} in ${mine} or ${schema.mediaReplacements.toId} in ${mine}`,
        );
    await db
      .delete(schema.mediaAssets)
      .where(eq(schema.mediaAssets.folder, folder));
    await db.delete(schema.user).where(eq(schema.user.id, id("user")));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});
