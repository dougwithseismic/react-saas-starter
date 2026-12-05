/*
 * A deleted account, taken out of automations for people (PRD 123, part
 * A): the automations it's going through stop, and its runs go with every
 * step they took (the emails sent to it, and what they earned), as do the
 * tags on its address. Runs started by its address alone (a guest order, a
 * newsletter confirmation) go too. Its unsubscribe stays: it's a "don't
 * email this address", kept like a newsletter suppression.
 */
import { type Database, eq, or, schema } from "@repo/db";

/** Run before the user row goes (Better Auth's delete hook). */
export async function forgetFlowAccount(db: Database, userId: string) {
  const {
    automationFlowRuns: runs,
    automationTags: tags,
    user: users,
  } = schema;
  const [found] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId));
  const email = found?.email.trim().toLowerCase();
  // Their steps go with them (on delete cascade).
  await db
    .delete(runs)
    .where(
      email
        ? or(eq(runs.userId, userId), eq(runs.email, email))
        : eq(runs.userId, userId),
    );
  if (email) await db.delete(tags).where(eq(tags.email, email));
}
