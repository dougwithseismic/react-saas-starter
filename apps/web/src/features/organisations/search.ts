import { workspaceAuditActions } from "@repo/contracts";
import { z } from "zod";
export const organisationSearch = z.object({
  organisationId: z.string().max(200).optional(),
});

// The audit log's filters (PRD 68).
export const workspaceAuditSearch = z.object({
  actor: z.string().max(200).optional().catch(undefined),
  action: z.enum(workspaceAuditActions).optional().catch(undefined),
  page: z.coerce.number().int().min(2).max(10_000).optional().catch(undefined),
});
export type WorkspaceAuditSearch = z.infer<typeof workspaceAuditSearch>;
