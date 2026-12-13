/**
 * pnpm starter:upgrade (PRD 184): linear release upgrades for forked starter apps.
 *
 *   pnpm starter:upgrade                  status, upstream releases & Core Drift Report
 *   pnpm starter:upgrade latest           upgrade linearly onto upgrade/latest
 *   pnpm starter:upgrade v1.2.0           upgrade linearly to release tag v1.2.0
 *   pnpm starter:upgrade latest --dry-run preview files without modifying git
 *   pnpm starter:upgrade --continue       finish after resolving Core conflicts
 *   pnpm starter:upgrade --abort          cancel and return to your original branch
 */
import { runCli } from "./main.ts";

process.exitCode = runCli(process.argv.slice(2));
