/*
 * Puts the site template's pages back as they ship: every template address is
 * replaced (draft and published) with the template's content. Pages at other
 * addresses are left alone. The template's answers library (authors, topics and
 * answers) and glossary are added where their addresses and names are free,
 * its sample products to a store with nothing in it, the sample course on a
 * site with no courses, the sample spaces and posts (by the first admin) to
 * a community with no spaces, the sample events (weekly office hours and a
 * past live lesson, PRD 102 part E) to a calendar with none, the first
 * newsletter issue (on the web only) to a newsletter with no posts, the
 * sample polls (PRD 120 part B) to a community with none and the first
 * issue, the sample chat space beside the sample spaces to a community with
 * no chat, the sample support conversation once (PRD 140 part B2), and the
 * forms the showcases use (PRD 106).
 * The sample components the about page's cards are made of (PRD 78, part
 * A2) come first, as the site patch adds them
 * (modules/pages/template-reset.ts): one an admin deleted or changed is
 * left alone, and the pages hold instances only of the ones that are still
 * the template's, the rest drawn as plain layers. For development; edits to
 * template pages are lost.
 *
 *   pnpm --filter @repo/server site:reset
 */
import { createDatabase, type Database } from "@repo/db";
import { createAnswers } from "../src/modules/answers/service.js";
import {
  describeCommunityChatSample,
  installCommunityChatSample,
} from "../src/modules/community/chat-sample.js";
import {
  describeEventSamples,
  installEventSamples,
} from "../src/modules/community/event-samples.js";
import {
  describeCommunitySamples,
  installCommunitySamples,
} from "../src/modules/community/samples.js";
import { describeSampleComponents } from "../src/modules/components/samples.js";
import { installSampleCourse } from "../src/modules/courses/service.js";
import {
  describePublicEventSamples,
  installPublicEventSamples,
} from "../src/modules/events/samples.js";
import {
  installShowcaseForms,
  showcasePagesHeld,
} from "../src/modules/forms/showcases.js";
import { createGlossary } from "../src/modules/glossary/service.js";
import {
  describeNewsletterSamples,
  installNewsletterSamples,
} from "../src/modules/newsletter/samples.js";
import { sitePatchActor } from "../src/modules/pages/template-patch.js";
import { resetTemplatePages } from "../src/modules/pages/template-reset.js";
import {
  describeCommunityPollSample,
  describeNewsletterPollSample,
  installCommunityPollSample,
  installNewsletterPollSample,
} from "../src/modules/polls/samples.js";
import { createStoreSamples } from "../src/modules/store/samples.js";
import {
  describeSupportSample,
  installSupportSample,
} from "../src/modules/support/samples.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL");

const at = new Date();
const { db, pool } = createDatabase(url);
// In one transaction: a failure, or a glossary name taken meanwhile,
// leaves the site as it was.
const {
  slugs,
  components,
  community,
  events,
  publicEvents,
  newsletter,
  polls,
  chat,
  support,
} = await db.transaction(async (tx) => {
  // A showcase whose form can't be added is left out (PRD 106).
  const held = await showcasePagesHeld(tx);
  for (const page of held)
    console.log(`Left out ${page.slug}: ${page.reason}.`);
  const { slugs, components } = await resetTemplatePages(tx, {
    at,
    details: { siteReset: true },
    leave: held.map((page) => page.slug),
  });
  const within = tx as unknown as Database;
  await createAnswers(within).installTemplate(null);
  await createGlossary(within).installTemplate(null);
  await installSampleCourse(tx, { actorId: null });
  await installShowcaseForms(tx, { actor: sitePatchActor, at });
  return {
    slugs,
    components,
    community: await installCommunitySamples(tx),
    events: await installEventSamples(tx),
    publicEvents: await installPublicEventSamples(tx),
    newsletter: await installNewsletterSamples(tx),
    polls: {
      community: await installCommunityPollSample(tx),
      newsletter: await installNewsletterPollSample(tx),
    },
    chat: await installCommunityChatSample(tx),
    support: await installSupportSample(tx),
  };
});
const samples = createStoreSamples(db);
console.log(`Installed ${slugs.length} template pages: ${slugs.join(", ")}`);
console.log(describeSampleComponents(components, true));
console.log(samples.describe(await samples.install(sitePatchActor), true));
console.log(describeCommunitySamples(community, true));
console.log(describeEventSamples(events, true));
console.log(describePublicEventSamples(publicEvents, true));
console.log(describeNewsletterSamples(newsletter, true));
console.log(describeCommunityPollSample(polls.community, true));
console.log(describeNewsletterPollSample(polls.newsletter, true));
console.log(describeCommunityChatSample(chat, true));
console.log(describeSupportSample(support, true));
await pool.end();
