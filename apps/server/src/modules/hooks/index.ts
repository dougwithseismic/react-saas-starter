// What apps/server/src/app/ imports (PRD 105): defineApp and its types,
// and the test helper. Kept stable so the buyer's folder survives updates.
export {
  type AppDefinition,
  defineApp,
  type Guard,
  type GuardContext,
  type GuardInput,
  type GuardResult,
  type Hook,
  type HookContext,
  type HookFunction,
} from "./define.js";
export { type FiredEvent, fireAppEvent } from "./testing.js";
