import type { AgentProposal } from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";

/**
 * A proposal as a read-only account reads it (PRD 114): what a real person
 * asked an agent for, and what came back, can hold what people wrote under
 * any key a tool picks (a note's `text`, its `replies`), so both go through
 * the strict allowlist, as an audit entry's details do: ids, counts, the
 * product's codes, masked emails and initials stay, every other string is
 * hidden. The demo's own proposals read in full.
 */
export function proposalShown(
  proposal: AgentProposal,
  privacy: Privacy,
): AgentProposal {
  const ids = [proposal.id, proposal.user?.id];
  if (privacy.shows(...ids)) return proposal;
  return {
    ...proposal,
    input: privacy.details(proposal.input),
    user: privacy.person(proposal.user),
    result: privacy.details(proposal.result),
    error: proposal.error && {
      ...proposal.error,
      message: privacy.emailsIn(proposal.error.message),
    },
    reason: privacy.text(proposal.reason),
    decidedBy: privacy.person(proposal.decidedBy),
  };
}
