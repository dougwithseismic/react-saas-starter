/*
 * Your active modules (PRD 182). This file belongs to your app: upstream
 * upgrades never overwrite it.
 *
 * Pick a starting preset — "all", "saas", "creator", "commerce", or "minimal"
 * — and toggle individual optional modules on or off. Core (auth, organisations,
 * billing/payments, email, hooks, analytics, site foundation and admin shell)
 * is always active.
 *
 * Disabled modules automatically:
 *   - return 404 (MODULE_DISABLED) on their API routes
 *   - skip their background scheduler workers
 *   - hide their tools from MCP and WebMCP
 *   - disappear from the Admin sidebar and ⌘K search
 *
 * Example for a lean B2B SaaS app:
 *   export default defineModules({
 *     preset: "saas",
 *     modules: {
 *       affiliates: false,
 *       links: false,
 *     },
 *   });
 */
import { defineModules } from "../modules.js";

export const platformModules = defineModules({
  preset: "all",
});

export default platformModules;
