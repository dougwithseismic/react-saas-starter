import type { AgentJob } from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";

/**
 * A job as a read-only account sees it (PRD 152): who it's about and who
 * claimed it masked, the agent's summary hidden, and any address in the
 * instructions masked. Sample jobs, and the viewer's own, read whole.
 */
export function agentJobShown<T extends AgentJob>(job: T, privacy: Privacy): T {
  if (!privacy.masks) return job;
  const ids = [job.id, job.person?.id ?? null];
  return {
    ...job,
    instructions: privacy.emailsIn(job.instructions, ...ids),
    person: privacy.person(job.person, job.id),
    claimedBy: privacy.person(job.claimedBy, job.id),
    summary: privacy.text(job.summary, ...ids),
  };
}
