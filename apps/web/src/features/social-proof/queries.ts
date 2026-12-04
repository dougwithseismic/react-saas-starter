// The Social proof block's counts (PRD 95, part B): verified sign-ups and
// paying customers, rounded down, or null below their floors.
import { socialProofSchema } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const socialProofOptions = queryOptions({
  queryKey: ["social-proof"],
  queryFn: ({ signal }) => api("/api/site/proof", socialProofSchema, signal),
  staleTime: 5 * 60_000,
  retry: false,
});
