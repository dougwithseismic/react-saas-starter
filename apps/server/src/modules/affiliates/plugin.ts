import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import type { Logger } from "../../lib/logger.js";
import { type Referrals, readReferral } from "./referrals.js";

function failed(logger: Pick<Logger, "warn">, step: string, error: unknown) {
  logger.warn(
    {
      step,
      errorName: error instanceof Error ? error.name : "Error",
    },
    "Affiliate attribution failed; the account action went ahead",
  );
}

// Reads the referral cookie when someone signs up and when they create an
// organisation. Attribution never blocks either: a failure is logged and the
// account action goes ahead unattributed. When an affiliate deletes their
// account, their affiliate row is closed and stripped of personal details.
export function affiliatePlugin(
  referrals: Referrals,
  logger: Pick<Logger, "warn">,
) {
  return {
    id: "affiliates",
    init() {
      return {
        options: {
          databaseHooks: {
            user: {
              create: {
                // Runs after the sign-up transaction commits.
                after: async (user, context) => {
                  try {
                    await referrals.recordSignup(
                      user.id,
                      readReferral(context?.headers?.get("cookie")),
                    );
                  } catch (error) {
                    failed(logger, "signup", error);
                  }
                },
              },
              delete: {
                // Unlike attribution this one can fail the deletion: an
                // account must not go while its payout details stay.
                before: async (user) => {
                  await referrals.closeAccount(user.id);
                },
              },
            },
          },
        },
      };
    },
    hooks: {
      after: [
        {
          matcher: (context) => context.path === "/organization/create",
          handler: createAuthMiddleware(async (context) => {
            const created = context.context.returned as
              | { id?: unknown; members?: { userId?: unknown }[] }
              | undefined;
            if (
              !created ||
              created instanceof Error ||
              typeof created.id !== "string"
            )
              return;
            const creatorId = created.members?.[0]?.userId;
            if (typeof creatorId !== "string") return;
            try {
              await referrals.attributeOrganization(
                created.id,
                creatorId,
                readReferral(context.headers?.get("cookie")),
              );
            } catch (error) {
              failed(logger, "organization", error);
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
