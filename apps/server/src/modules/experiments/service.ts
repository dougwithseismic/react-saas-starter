/**
 * Experiments service coordinator and public facade (PRD 32, 43, 44, 53, 61,
 * 62, 84, 93, 149).
 *
 * Composes the domain sub-modules (`service-shared`, `service-admin`,
 * `service-variants`, `service-assign`, `service-revenue`, `service-results`)
 * and re-exports every public type and helper so external callers depend only
 * on `modules/experiments/service.js`.
 */
import type { Database } from "@repo/db";
import { createExperimentAdmin } from "./service-admin.js";
import { createExperimentAssign } from "./service-assign.js";
import { createExperimentResults } from "./service-results.js";
import { createExperimentRevenue } from "./service-revenue.js";
import {
  createExperimentsRuntime,
  type ExperimentsOptions,
} from "./service-shared.js";
import { createExperimentVariants } from "./service-variants.js";

export {
  copyName,
  type ExperimentCreateInput,
  type ExperimentsOptions,
  linkGoal,
  type OrderRevenue,
  runningExperimentIds,
} from "./service-shared.js";

export function createExperiments(
  db: Database,
  options: ExperimentsOptions = {},
) {
  const runtime = createExperimentsRuntime(db, options);
  const resultsApi = createExperimentResults(runtime);
  const assignApi = createExperimentAssign(runtime);
  const revenueApi = createExperimentRevenue(runtime, assignApi);
  const variantsApi = createExperimentVariants(runtime, resultsApi);
  const adminApi = createExperimentAdmin(runtime);

  return {
    hooks: revenueApi.hooks,
    creditOrder: revenueApi.creditOrder,
    refundOrder: revenueApi.refundOrder,
    get: runtime.get,
    onFinished: adminApi.onFinished,
    dashboard: resultsApi.dashboard,
    list: adminApi.list,
    onPage: adminApi.onPage,
    create: adminApi.create,
    update: adminApi.update,
    duplicate: adminApi.duplicate,
    remove: adminApi.remove,
    act: adminApi.act,
    results: resultsApi.results,
    segments: resultsApi.segments,
    linkResults: resultsApi.linkResults,
    runSchedule: adminApi.runSchedule,
    apply: variantsApi.apply,
    assign: assignApi.assign,
    setVariantContent: variantsApi.setVariantContent,
    rebase: variantsApi.rebase,
    convert: assignApi.convert,
    linkVisitor: assignApi.linkVisitor,
    recordSignup: assignApi.recordSignup,
    recordEvent: assignApi.recordEvent,
  };
}

export type Experiments = ReturnType<typeof createExperiments>;
