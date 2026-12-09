/**
 * The site template's sample community and newsletter, added when an admin
 * installs the template from Admin → Pages, as the site patch adds them to
 * production (PRDs 102, 106 and 120): the sample spaces and posts by that
 * admin, the sample events they host, the community poll and the sample
 * chat space, then the first newsletter issue and its poll, and the sample
 * support conversation (PRD 140, part B2). Each installer adds only to an empty
 * community, calendar, newsletter or poll list, so a site already in use is
 * left as it is. The community and the newsletter each go in one
 * transaction: a failure leaves none of that part there.
 */
import { type Database, eq, schema } from "@repo/db";
import { installCommunityChatSample } from "../community/chat-sample.js";
import { installEventSamples } from "../community/event-samples.js";
import { installCommunitySamples } from "../community/samples.js";
import { installPublicEventSamples } from "../events/samples.js";
import { installNewsletterSamples } from "../newsletter/samples.js";
import {
  installCommunityPollSample,
  installNewsletterPollSample,
} from "../polls/samples.js";
import { installSupportSample } from "../support/samples.js";

export async function installTemplateCommunity(db: Database, userId: string) {
  const [person] = await db
    .select({ email: schema.user.email })
    .from(schema.user)
    .where(eq(schema.user.id, userId));
  // In the audit log as the admin who installed the template.
  const actor = { actorId: userId, actorEmail: person?.email ?? userId };
  const by = person ? userId : undefined;
  await db.transaction(async (tx) => {
    await installCommunitySamples(tx, { actor, authorId: by });
    await installEventSamples(tx, { actor, hostId: by });
    await installPublicEventSamples(tx, { actor, hostId: by });
    await installCommunityPollSample(tx);
    await installCommunityChatSample(tx, { actor, authorId: by });
  });
  await db.transaction(async (tx) => {
    await installNewsletterSamples(tx);
    await installNewsletterPollSample(tx);
  });
  // The sample support conversation (PRD 140, part B2), by that admin.
  await installSupportSample(db, { actor });
}
