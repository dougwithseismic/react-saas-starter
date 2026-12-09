// Brings the site's pages up to the site template (PRD 91; see
// modules/pages/template-patch.ts): adds missing pages, replaces pages
// nobody has changed, and adds the template's new sections to the draft of
// pages that were edited. On a site the template was never installed on
// (a new, empty database) it adds every page and the answers library, as
// Admin → Pages → Install site template does. A site without courses gets
// the sample course (PRD 99), one that has had it since before its first
// lesson's worked examples, in place of PRD 128's tour of the course page,
// where that lesson is still as it was added, a store that has had the
// sample products since before the
// payment plan and the order bump two of them show (PRD 126), on each that
// is still as it was added, a community with no spaces the sample spaces
// and posts (PRD 102, part A1 follow-up), a calendar with no events weekly
// office hours and a past live lesson (PRD 102, part E), a newsletter with no posts the
// template's first issue and two sample issues, on the web only (PRD 106, part B), the sample
// spaces and the first issue a poll each (PRD 120, part B), a community
// with the sample spaces and no chat the sample chat space, Lounge, with a
// welcome message and its thread, the site the
// sample components the about page's cards are made of (PRD 78, part A2),
// unless an admin deleted them, the showcases' pages come with the forms they use
// (PRD 106), MCP analytics gets the sample agent activity once
// (PRD 113, part A2), Admin → Support the sample conversation once
// (PRD 140, part B2), and words installed once that a release changes get
// their content fixes where they're still exactly as they were (PRD 133;
// see modules/pages/content-fixes.ts). A dry run unless told
// `--apply`. Run inside the server's container, where its database is:
//
//   node apps/server/dist/site-patch.mjs                  # what it would do
//   node apps/server/dist/site-patch.mjs --apply          # do it
//   node apps/server/dist/site-patch.mjs --skip pricing   # leave a page be
//   node apps/server/dist/site-patch.mjs --skip glossary  # no glossary terms
//   node apps/server/dist/site-patch.mjs --skip store-samples  # no sample products
//   node apps/server/dist/site-patch.mjs --skip community-samples  # no sample spaces
//   node apps/server/dist/site-patch.mjs --skip event-samples  # no sample events
//   node apps/server/dist/site-patch.mjs --skip newsletter-samples  # no sample issues
//   node apps/server/dist/site-patch.mjs --skip poll-samples  # no sample polls
//   node apps/server/dist/site-patch.mjs --skip chat-samples  # no sample chat space
//   node apps/server/dist/site-patch.mjs --skip sample-components  # no sample components
//   node apps/server/dist/site-patch.mjs --skip agent-samples  # no sample agent calls
//   node apps/server/dist/site-patch.mjs --skip support-samples  # no sample conversation
//   node apps/server/dist/site-patch.mjs --skip content-fixes  # leave old words be
//   node apps/server/dist/site-patch.mjs --skip free-lesson  # leave the free lesson be
//   node apps/server/dist/site-patch.mjs --replace home   # over its edits
//
// `--skip <slug>` and `--replace <slug>` (or its address, like /pricing)
// can each be given more than once. `--replace` makes the page the
// template's again even though a person edited it, dropping its unpublished
// changes; the copy it replaces stays in the page's history to restore. Locally: pnpm --filter @repo/server site:patch [--apply]. It prints
// the report; nothing it prints holds a password or key.
import {
  siteTemplate,
  slugFromPath,
  templateNewsletterIssue,
} from "@repo/contracts";
import { createDatabase, type Database } from "@repo/db";
import buyerApp from "./app/index.js";
import { createAnswers } from "./modules/answers/service.js";
import {
  describeCommunityChatSample,
  installCommunityChatSample,
} from "./modules/community/chat-sample.js";
import {
  describeEventSamples,
  installEventSamples,
} from "./modules/community/event-samples.js";
import {
  describeCommunitySamples,
  installCommunitySamples,
} from "./modules/community/samples.js";
import {
  sitePatchComponents,
  skippedSampleComponents,
} from "./modules/components/samples.js";
import {
  describeSampleFreeLesson,
  updateSampleFreeLesson,
} from "./modules/courses/samples.js";
import { installSampleCourse } from "./modules/courses/service.js";
import {
  describePublicEventSamples,
  installPublicEventSamples,
} from "./modules/events/samples.js";
import {
  installShowcaseForms,
  showcasePagesHeld,
} from "./modules/forms/showcases.js";
import { createGlossary } from "./modules/glossary/service.js";
import { createAppEvents } from "./modules/hooks/service.js";
import { sitePatchSampleActivity } from "./modules/mcp-analytics/samples.js";
import {
  describeNewsletterSamples,
  installNewsletterSamples,
} from "./modules/newsletter/samples.js";
import {
  describeContentFixes,
  runContentFixes,
} from "./modules/pages/content-fixes.js";
import {
  describeSitePatch,
  pageFingerprint,
  runSitePatch,
  sitePatchActor,
  templateRows,
} from "./modules/pages/template-patch.js";
import templateVersions from "./modules/pages/template-versions.json" with {
  type: "json",
};
import {
  describeCommunityPollSample,
  describeNewsletterPollSample,
  installCommunityPollSample,
  installNewsletterPollSample,
} from "./modules/polls/samples.js";
import { createStoreSamples } from "./modules/store/samples.js";
import {
  describeSupportSample,
  installSupportSample,
} from "./modules/support/samples.js";

const usage =
  "Usage: node apps/server/dist/site-patch.mjs [--apply] [--skip <slug>]... [--replace <slug>]...";
const args = process.argv.slice(2);
let apply = false;
const lists = { skip: [] as string[], replace: [] as string[] };
const problems: string[] = [];
for (let index = 0; index < args.length; index++) {
  const arg = args[index] as string;
  const flag = (["skip", "replace"] as const).find(
    (name) => arg === `--${name}` || arg.startsWith(`--${name}=`),
  );
  if (arg === "--apply") apply = true;
  else if (flag) {
    const value =
      arg === `--${flag}` ? args[++index] : arg.slice(flag.length + 3);
    if (!value || value.startsWith("--"))
      problems.push(`--${flag} needs a page's slug, like --${flag} pricing`);
    else lists[flag].push(slugFromPath(value));
  } else problems.push(`Unknown argument ${arg}`);
}
// `--skip glossary` leaves the template's glossary out (PRD 96),
// `--skip store-samples` the store's sample products (PRD 98),
// `--skip community-samples` the community's sample spaces (PRD 102),
// `--skip event-samples` its sample events (PRD 102, part E) and the
// sample events for anyone on /events (PRD 147),
// `--skip newsletter-samples` the newsletter's sample issues (PRD 106, part B),
// `--skip poll-samples` the sample polls (PRD 120, part B),
// `--skip chat-samples` the sample chat space,
// `--skip sample-components` the sample components (PRD 78, part A2),
// `--skip agent-samples` the sample agent activity (PRD 113, part A2),
// `--skip support-samples` the sample support conversation (PRD 140, part B2),
// `--skip content-fixes` the content fixes (PRD 133) and
// `--skip free-lesson` the sample course's free lesson's worked examples.
const steps = [
  "glossary",
  "store-samples",
  "community-samples",
  "event-samples",
  "newsletter-samples",
  "poll-samples",
  "chat-samples",
  "sample-components",
  "agent-samples",
  "support-samples",
  "content-fixes",
  "free-lesson",
] as const;
const skipped = (step: (typeof steps)[number]) => lists.skip.includes(step);
const skipGlossary = skipped("glossary");
const skipSamples = skipped("store-samples");
const skipCommunity = skipped("community-samples");
const skipEvents = skipped("event-samples");
const skipNewsletter = skipped("newsletter-samples");
const skipPolls = skipped("poll-samples");
const skipChat = skipped("chat-samples");
const skipComponents = skipped("sample-components");
const skipAgents = skipped("agent-samples");
const skipSupport = skipped("support-samples");
const skipFixes = skipped("content-fixes");
const skipFreeLesson = skipped("free-lesson");
// The rest are pages.
const skip = lists.skip.filter(
  (slug) => !(steps as readonly string[]).includes(slug),
);
const { replace } = lists;
const slugs = new Set(siteTemplate.map((page) => page.slug));
for (const slug of [...skip, ...replace])
  if (!slugs.has(slug)) problems.push(`No template page has the slug ${slug}`);
for (const slug of replace)
  if (skip.includes(slug))
    problems.push(`${slug} is named with both --skip and --replace`);
const url = process.env.DATABASE_URL;
if (problems.length || !url) {
  console.error(
    problems.length ? `${problems.join(". ")}. ${usage}` : "Set DATABASE_URL.",
  );
  process.exit(1);
}
const known = templateVersions.versions as Record<string, string[]>;
const stale = templateRows().filter(
  (page) => !known[page.slug]?.includes(pageFingerprint(page)),
);
if (stale.length)
  console.warn(
    `The fingerprints on record are older than the template (${stale.length} pages), so pages from the newest release count as edited. Refresh them with pnpm --filter @repo/server site:versions.`,
  );
const { db, pool } = createDatabase(url);
// Each page it publishes raises page.published (PRD 105) in its
// transaction; the server's worker runs the buyer's hooks for it, and the
// publish notification reads it.
const appEvents = createAppEvents(db, { app: buyerApp, worker: false });
try {
  const patch = await runSitePatch(db, {
    apply,
    skip,
    replace,
    onPublished: appEvents.pagePublished,
    // Inside the patch's transaction, which has the database's queries.
    answers: async (tx) =>
      (await createAnswers(tx as unknown as Database).installTemplate(null))
        .created,
    // The template's glossary (PRD 96), unless left out.
    glossary: skipGlossary
      ? undefined
      : async (tx, write) =>
          (
            await createGlossary(tx as unknown as Database).installTemplate(
              null,
              {
                patch: true,
                apply: write,
                point: templateVersions.point,
              },
            )
          ).created,
    // The template's sample products, on a store with nothing in it yet;
    // on one that had them before, the sample bundle (PRD 93, part D1),
    // the sample course sold alone (PRD 99, part C1), and the payment plan
    // and the order bump two samples show (PRD 126), each only on a
    // product that's still as it was added.
    store: skipSamples
      ? undefined
      : async (tx, write) => {
          const samples = createStoreSamples(tx as unknown as Database);
          const result = await samples.install(sitePatchActor, {
            apply: write,
          });
          const missing = result.added
            ? []
            : await samples.addMissing(sitePatchActor, {
                apply: write,
              });
          const offers = result.added
            ? []
            : await samples.addOffers(sitePatchActor, { apply: write });
          return samples.describe(result, write, missing, offers);
        },
    // The sample course (PRD 99), on a site that has no courses.
    courses: (tx, { apply, at }) =>
      installSampleCourse(tx, { actorId: null, at, apply }),
    // Its free lesson's worked examples, on a site that has had it since
    // before, where the lesson is still as it was added.
    lessons: skipFreeLesson
      ? undefined
      : async (tx, { apply, at }) =>
          describeSampleFreeLesson(
            await updateSampleFreeLesson(tx, { apply, at }),
            apply,
          ),
    // The sample spaces and posts (PRD 102, part A1 follow-up), on a
    // community with no spaces, by the first admin; then the sample events
    // (part E) in those spaces, on a calendar with no events, the sample
    // poll (PRD 120, part B), on a community with no polls, and the sample
    // chat space beside them, on a community with no chat.
    community:
      skipCommunity && skipEvents && skipPolls && skipChat
        ? undefined
        : async (tx, { apply, at }) => {
            const spaces = skipCommunity
              ? null
              : await installCommunitySamples(tx, { apply, at });
            // A dry run hasn't added the spaces the samples go in yet.
            const withSampleSpaces = !apply && !!spaces?.added;
            return [
              spaces
                ? describeCommunitySamples(spaces, apply)
                : "Community: sample spaces left out, as --skip community-samples asks.",
              skipEvents
                ? "Events: sample events left out, as --skip event-samples asks."
                : describeEventSamples(
                    await installEventSamples(tx, {
                      apply,
                      at,
                      withSampleSpaces,
                    }),
                    apply,
                  ),
              ...(skipEvents
                ? []
                : [
                    describePublicEventSamples(
                      await installPublicEventSamples(tx, { apply, at }),
                      apply,
                    ),
                  ]),
              skipPolls
                ? "Polls: the sample community poll left out, as --skip poll-samples asks."
                : describeCommunityPollSample(
                    await installCommunityPollSample(tx, {
                      apply,
                      at,
                      withSampleSpaces,
                    }),
                    apply,
                  ),
              skipChat
                ? "Chat: the sample chat space left out, as --skip chat-samples asks."
                : describeCommunityChatSample(
                    await installCommunityChatSample(tx, {
                      apply,
                      at,
                      withSampleSpaces,
                    }),
                    apply,
                  ),
            ].join("\n");
          },
    // The template's first newsletter issue (PRD 106, part B), to a
    // newsletter with no posts, on the web only; then its poll (PRD 120,
    // part B), while the issue is as the template added it.
    newsletter:
      skipNewsletter && skipPolls
        ? undefined
        : async (tx, { apply, at }) => {
            const issue = skipNewsletter
              ? null
              : await installNewsletterSamples(tx, { apply, at });
            return [
              issue
                ? describeNewsletterSamples(issue, apply)
                : "Newsletter: sample issues left out, as --skip newsletter-samples asks.",
              skipPolls
                ? "Polls: the first issue's poll left out, as --skip poll-samples asks."
                : describeNewsletterPollSample(
                    await installNewsletterPollSample(tx, {
                      apply,
                      at,
                      // A dry run hasn't added the issue it goes on yet:
                      // the tour, not only the samples dated before it.
                      withIssue:
                        !apply &&
                        !!issue?.added?.includes(templateNewsletterIssue.title),
                    }),
                    apply,
                  ),
            ].join("\n");
          },
    // The sample components (PRD 78, part A2), before the pages that hold
    // their instances; left out, the pages draw their cards as plain layers.
    components: skipComponents ? skippedSampleComponents : sitePatchComponents,
    // The forms the showcases use (PRD 106), beside their pages; a
    // showcase whose form can't be added is left out.
    forms: (tx, options) => installShowcaseForms(tx, options),
    held: (tx) => showcasePagesHeld(tx),
    // MCP analytics' sample agent activity (PRD 113, part A2), once.
    agents: skipAgents
      ? undefined
      : (tx, { apply, at }) =>
          sitePatchSampleActivity(tx, { apply, at, actor: sitePatchActor }),
    // The sample support conversation (PRD 140, part B2), once.
    support: skipSupport
      ? undefined
      : async (tx, { apply, at }) =>
          describeSupportSample(
            await installSupportSample(tx, { apply, at }),
            apply,
          ),
    // The content fixes (PRD 133), each where the words are still exactly
    // as they were.
    fixes: skipFixes
      ? undefined
      : async (tx, options) =>
          describeContentFixes(
            await runContentFixes(tx, options),
            options.apply,
          ),
  });
  console.log(
    describeSitePatch(patch.actions, {
      apply,
      installed: patch.installed,
      reached: patch.reached,
      answers: patch.answers,
      glossary: patch.glossary,
      hidden: patch.hidden,
      store: skipSamples
        ? "Store: sample products left out, as --skip store-samples asks."
        : patch.store,
      courses: patch.courses,
      lessons:
        skipFreeLesson && !patch.courses?.length
          ? "Courses: the free lesson left as it is, as --skip free-lesson asks."
          : patch.lessons,
      community:
        skipCommunity && skipEvents && skipPolls && skipChat
          ? "Community: sample spaces, events, poll and chat space left out, as --skip community-samples, --skip event-samples, --skip poll-samples and --skip chat-samples ask."
          : patch.community,
      newsletter:
        skipNewsletter && skipPolls
          ? "Newsletter: sample issues and the first issue's poll left out, as --skip newsletter-samples and --skip poll-samples ask."
          : patch.newsletter,
      components: patch.components,
      forms: patch.forms,
      agents: skipAgents
        ? "MCP analytics: sample agent activity left out, as --skip agent-samples asks."
        : patch.agents,
      support: skipSupport
        ? "Support: the sample conversation left out, as --skip support-samples asks."
        : patch.support,
      fixes: skipFixes
        ? "Content fixes: left out, as --skip content-fixes asks."
        : patch.fixes,
    }),
  );
} catch (error) {
  console.error(
    `The site patch stopped, and nothing was written: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
