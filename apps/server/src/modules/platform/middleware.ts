import {
  moduleForApiPath,
  type ResolvedPlatformModules,
} from "@repo/contracts";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../lib/context.js";

/**
 * Blocks HTTP requests targeting optional modules that are turned off in
 * `packages/contracts/src/app/modules.ts`, answering 404 MODULE_DISABLED
 * before the module's route handlers run.
 */
export function moduleGuard(
  modules: ResolvedPlatformModules,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const owner = moduleForApiPath(c.req.path);
    if (owner && !modules.enabled.has(owner)) {
      return c.json(
        {
          error: {
            code: "MODULE_DISABLED",
            message: `The "${owner}" module is disabled in packages/contracts/src/app/modules.ts.`,
            module: owner,
          },
        },
        404,
      );
    }
    await next();
  };
}
