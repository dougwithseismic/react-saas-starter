/*
 * Stages a database on this machine for recording the feature clips (PRD
 * 89): drops and recreates it, migrates it, installs the site template
 * and its sample course, signs up an admin and the demo account (Jordan
 * Ellis, a viewer who owns Northwind Studio), and adds the demo
 * organisation's sample data (PRD 56 and 85), the store's sample
 * products (PRD 93), the community's sample spaces and posts (PRD 102)
 * with the sample data's replies on them, and the sample chat space, with
 * the community clip's thread, report and held post, the sample support
 * conversation (PRD 140, part B2), and the admin part way through the
 * sample course for members' home.
 * Then it writes both accounts' session cookies to --out, for the
 * recorder (apps/web/tests/demos/record.ts), which runs this with the same
 * variables as the server it starts.
 *
 *   DATABASE_URL=postgres://...@127.0.0.1:5499/starter_demos \
 *     BETTER_AUTH_SECRET=... BETTER_AUTH_URL=https://starter.withseismic.com \
 *     APP_ORIGIN=https://starter.withseismic.com \
 *     pnpm --filter @repo/server exec tsx scripts/demos-stage.ts --out sessions.json
 *
 * It deletes everything in the database, so it only takes one on this
 * machine whose name says it's for demos (has "demo" in it), and never the
 * one a .env file gives the app (apps/server/.env or the root .env). The
 * accounts' passwords are random and never written down; the clips sign
 * in with the cookies.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { sampleDataPrefix } from "@repo/contracts";
import { createDatabase, eq, schema } from "@repo/db";
import { migrateDatabase } from "@repo/db/migrate";
import { readEnvironment } from "../src/config/env.js";
import { createAnswers } from "../src/modules/answers/service.js";
import { createAuth } from "../src/modules/auth/auth.js";
import { installCommunityChatSample } from "../src/modules/community/chat-sample.js";
import { installEventSamples } from "../src/modules/community/event-samples.js";
import { installCommunitySamples } from "../src/modules/community/samples.js";
import { installSampleCourse } from "../src/modules/courses/service.js";
import {
  applySampleCommunity,
  planSampleCommunity,
} from "../src/modules/demo/sample-community.js";
import {
  applySampleData,
  planSampleData,
} from "../src/modules/demo/sample-data.js";
import { installShowcaseForms } from "../src/modules/forms/showcases.js";
import { installNewsletterSamples } from "../src/modules/newsletter/samples.js";
import { sitePatchActor } from "../src/modules/pages/template-patch.js";
import { resetTemplatePages } from "../src/modules/pages/template-reset.js";
import { createStoreSamples } from "../src/modules/store/samples.js";
import { installSupportSample } from "../src/modules/support/samples.js";
import { stageBusinessClips } from "./demos-stage-biz.js";
import { stageCommunityClip } from "./demos-stage-community.js";
import { stageMembersHome } from "./demos-stage-members.js";
import { stageSite } from "./demos-stage-site.js";

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

const demoAccounts = {
  admin: { name: "Avery Chen", email: "avery@northwind.example" },
  demo: { name: "Jordan Ellis", email: "jordan@northwind.example" },
} as const;

const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
const out = outAt >= 0 ? args[outAt + 1] : undefined;
const env = readEnvironment();
const target = new URL(env.DATABASE_URL);
const name = decodeURIComponent(target.pathname.slice(1));
if (!localHosts.has(target.hostname))
  throw new Error(
    `demos:stage only resets a database on this machine, not ${target.hostname}`,
  );
if (!/^[a-z][a-z0-9_]*$/.test(name))
  throw new Error(`"${name}" isn't a database name demos:stage will reset`);
if (!name.includes("demo"))
  throw new Error(
    `demos:stage resets the database it's given, so it only takes one named for demos: "${name}" has no "demo" in it. Create one like starter_demos and use that.`,
  );
// The app's own database, from whichever .env files there are.
const sameDatabase = (a: URL, b: URL) =>
  localHosts.has(a.hostname) === localHosts.has(b.hostname) &&
  (localHosts.has(a.hostname) || a.hostname === b.hostname) &&
  (a.port || "5432") === (b.port || "5432") &&
  a.pathname === b.pathname;
for (const file of ["../.env", "../../../.env"]) {
  const path = fileURLToPath(new URL(file, import.meta.url));
  if (!existsSync(path)) continue;
  const configured = parseEnv(readFileSync(path, "utf8")).DATABASE_URL;
  const app = configured ? URL.parse(configured) : null;
  if (app && sameDatabase(app, target))
    throw new Error(
      `${name} is the database ${path} gives the app, and demos:stage would wipe it. Record into a database of its own, like starter_demos.`,
    );
}
if (!out) throw new Error("Pass --out <file> for the sessions");

// A fresh database, from the server's maintenance one.
const maintenance = new URL(target);
maintenance.pathname = "/postgres";
const admin = createDatabase(maintenance.href);
try {
  await admin.pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.pool.query(`CREATE DATABASE "${name}"`);
} finally {
  await admin.pool.end();
}
await migrateDatabase(
  env.DATABASE_URL,
  fileURLToPath(new URL("../../../packages/db/drizzle", import.meta.url)),
);

const { db, pool } = createDatabase(env.DATABASE_URL);
try {
  // The site as it ships (site:reset), with its sample components (PRD 78,
  // part A2) and answers library.
  const at = new Date();
  await db.transaction((tx) =>
    resetTemplatePages(tx, { at, details: { demosStage: true } }),
  );
  await createAnswers(db).installTemplate(null);
  // The sample course, for its lesson clips (PRD 99, part B2).
  await installSampleCourse(db, { actorId: null, at });
  // The forms the showcases use (PRD 106).
  await installShowcaseForms(db, { actor: sitePatchActor, at });

  const auth = createAuth(db, env);
  // A just-signed-up account under a `sample_` id, with its sign-in and
  // session moved along (their keys only cascade on delete).
  const asSample = (from: string, name: string) =>
    db.transaction(async (tx) => {
      const to = `${sampleDataPrefix}user_${name}`;
      const [row] = await tx
        .select()
        .from(schema.user)
        .where(eq(schema.user.id, from));
      if (!row) throw new Error(`No account ${from} to move`);
      await tx
        .update(schema.user)
        .set({ email: `moving-${from}@example.invalid` })
        .where(eq(schema.user.id, from));
      await tx.insert(schema.user).values({ ...row, id: to });
      await tx
        .update(schema.account)
        .set({ userId: to })
        .where(eq(schema.account.userId, from));
      await tx
        .update(schema.session)
        .set({ userId: to })
        .where(eq(schema.session.userId, from));
      await tx.delete(schema.user).where(eq(schema.user.id, from));
      return to;
    });
  const sessions: Record<string, { name: string; value: string }[]> = {};
  const ids: Record<string, string> = {};
  for (const [key, account] of Object.entries(demoAccounts)) {
    const response = await auth.api.signUpEmail({
      body: {
        ...account,
        password: randomBytes(24).toString("base64url"),
      },
      asResponse: true,
    });
    if (!response.ok)
      throw new Error(`Couldn't sign up ${account.email}: ${response.status}`);
    const { user } = (await response.json()) as { user: { id: string } };
    // The admin is one of the demo's own people, so the demo account reads
    // their name in full (PRD 114): their id moves to a sample one.
    const id = key === "admin" ? await asSample(user.id, "avery") : user.id;
    ids[key] = id;
    await db
      .update(schema.user)
      .set({
        role: key === "admin" ? "admin" : "viewer",
        emailVerified: true,
      })
      .where(eq(schema.user.id, id));
    sessions[key] = response.headers.getSetCookie().map((cookie) => {
      const [pair = ""] = cookie.split(";");
      const at = pair.indexOf("=");
      return { name: pair.slice(0, at), value: pair.slice(at + 1) };
    });
  }

  const plan = await planSampleData(db, {
    demoEmail: demoAccounts.demo.email,
    env,
  });
  await applySampleData(db, plan);
  // The store's sample products, added by the admin as site:reset adds them.
  await createStoreSamples(db).installFor(ids.admin ?? "");
  // The community's sample spaces and posts, posted by the admin.
  await installCommunitySamples(db, {
    authorId: ids.admin,
    actor: {
      actorId: ids.admin ?? "",
      actorEmail: demoAccounts.admin.email,
    },
  });
  // The sample chat space beside them, written by the admin.
  await installCommunityChatSample(db, {
    authorId: ids.admin,
    actor: {
      actorId: ids.admin ?? "",
      actorEmail: demoAccounts.admin.email,
    },
  });
  // The sample data's replies on those posts: its run above came before
  // them, so it left them out.
  await applySampleCommunity(
    db,
    await planSampleCommunity(db, { now: new Date() }),
  );
  // The template's newsletter issue, published on the web as site:reset
  // adds it, so /newsletter isn't empty in the montage.
  await installNewsletterSamples(db);
  // The sample events (PRD 102, part E), hosted by the admin, for the
  // events clip.
  await installEventSamples(db, {
    hostId: ids.admin,
    actor: {
      actorId: ids.admin ?? "",
      actorEmail: demoAccounts.admin.email,
    },
  });
  // The sample support conversation (PRD 140, part B2), answered by the
  // admin, for the support clip.
  await installSupportSample(db, {
    actor: {
      actorId: ids.admin ?? "",
      actorEmail: demoAccounts.admin.email,
    },
  });
  // A thread with replies, a report and a held post, for the community clip.
  await stageCommunityClip(db, {
    adminId: ids.admin ?? "",
    demoId: ids.demo ?? "",
    now: new Date(),
  });
  await stageSite(db, ids.admin ?? "");
  await stageBusinessClips(db, { adminId: ids.admin ?? "" });
  // The admin part way through the sample course, for members' home.
  await stageMembersHome(db, ids.admin ?? "");
  // The demo account opens on its organisation, Northwind Studio.
  const [membership] = await db
    .select({ organizationId: schema.member.organizationId })
    .from(schema.member)
    .where(eq(schema.member.userId, ids.demo ?? ""));
  if (membership)
    await db
      .update(schema.session)
      .set({ activeOrganizationId: membership.organizationId })
      .where(eq(schema.session.userId, ids.demo ?? ""));
  await writeFile(out, JSON.stringify({ accounts: demoAccounts, sessions }));
  console.log(
    `Staged ${name}: the site template, ${demoAccounts.admin.email} (admin), ${demoAccounts.demo.email} (the demo account) and the sample data.`,
  );
} finally {
  await pool.end();
}
