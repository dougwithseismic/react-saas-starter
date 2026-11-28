import type { BetterAuthPlugin } from "better-auth";
import { visitorId } from "../experiments/visitor.js";
import type { Attribution } from "./attribution.js";

// Copies the visitor's first touch to a new account (PRD 38). It runs after
// the sign-up commits and never blocks it: recordSignup logs its own failures.
export function attributionPlugin(
  attribution: Pick<Attribution, "recordSignup">,
) {
  return {
    id: "attribution",
    init() {
      return {
        options: {
          databaseHooks: {
            user: {
              create: {
                after: async (user, context) => {
                  await attribution.recordSignup(
                    user.id,
                    visitorId(context?.headers?.get("cookie")),
                  );
                },
              },
            },
          },
        },
      };
    },
  } satisfies BetterAuthPlugin;
}
