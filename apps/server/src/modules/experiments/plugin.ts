import type { BetterAuthPlugin } from "better-auth";
import type { Logger } from "../../lib/logger.js";
import type { Experiments } from "./service.js";
import { visitorId } from "./visitor.js";

function failed(logger: Pick<Logger, "warn">, step: string, error: unknown) {
  logger.warn(
    {
      step,
      errorName: error instanceof Error ? error.name : "Error",
    },
    "Experiment tracking failed; the account action went ahead",
  );
}

type Tracking = Pick<Experiments, "recordSignup" | "linkVisitor">;

// Reads the exp_vid cookie when someone signs up or signs in, links the
// visitor's assignments to the account, and counts the sign-up goal on a new
// account. Tracking never blocks either: a failure is logged and the account
// action goes ahead.
export function experimentPlugin(
  experiments: Tracking,
  logger: Pick<Logger, "warn">,
) {
  return {
    id: "experiments",
    init() {
      return {
        options: {
          databaseHooks: {
            user: {
              create: {
                // Runs after the sign-up transaction commits.
                after: async (user, context) => {
                  try {
                    await experiments.recordSignup(
                      user.id,
                      visitorId(context?.headers?.get("cookie")),
                    );
                  } catch (error) {
                    failed(logger, "signup", error);
                  }
                },
              },
            },
            session: {
              create: {
                after: async (session, context) => {
                  try {
                    const visitor = visitorId(context?.headers?.get("cookie"));
                    if (visitor)
                      await experiments.linkVisitor(session.userId, visitor);
                  } catch (error) {
                    failed(logger, "session", error);
                  }
                },
              },
            },
          },
        },
      };
    },
  } satisfies BetterAuthPlugin;
}
