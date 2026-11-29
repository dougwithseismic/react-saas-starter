import { z } from "zod";

// The docs search lives in the address, so a search can be shared.
export const docsSearch = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
});
export type DocsSearch = z.infer<typeof docsSearch>;
