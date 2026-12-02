import type { AgentProposal } from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";

/**
 * A proposal as a read-only account reads it (PRD 114): what a real person
 * asked an agent for, and what came back, can name people, so emails and
 * names are masked and free text hidden; the demo's own proposals read in
 * full.
 */
export function proposalShown(
  proposal: AgentProposal,
  privacy: Privacy,
): AgentProposal {
  const ids = [proposal.id, proposal.user?.id];
  if (privacy.shows(...ids)) return proposal;
  return {
    ...proposal,
    input: privacy.scrub(proposal.input),
    user: privacy.person(proposal.user),
    result: privacy.scrub(proposal.result),
    error: proposal.error && {
      ...proposal.error,
      message: privacy.emailsIn(proposal.error.message),
    },
    reason: privacy.text(proposal.reason),
    decidedBy: privacy.person(proposal.decidedBy),
  };
}
