import {
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { subscribers } from "./audience.js";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Votes in polls (PRD 120). A poll is kept with its post (the `poll`
// column of community_posts and newsletter_posts), and its votes here by
// the poll's id: one row per voter and answer they chose. The voter is
// `u:<user id>` for a member, or `s:<subscriber id>` for a subscriber who
// voted from an email with no account at that address, so a member who
// votes on the site and from the email is one voter. Deleting the account
// or the subscriber takes their votes.
export const pollVotes = pgTable(
  "poll_votes",
  {
    pollId: text("poll_id").notNull(),
    answerId: text("answer_id").notNull(),
    voter: text("voter").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    subscriberId: text("subscriber_id").references(() => subscribers.id, {
      onDelete: "cascade",
    }),
    // web or email.
    via: text("via").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.pollId, t.voter, t.answerId] }),
    index("poll_votes_user_idx").on(t.userId),
    index("poll_votes_subscriber_idx").on(t.subscriberId),
  ],
);
