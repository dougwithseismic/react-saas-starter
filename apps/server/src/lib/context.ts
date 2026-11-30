import type { Auth } from "../modules/auth/auth.js";
export type Session = Auth["$Infer"]["Session"];
export type AppEnv = {
  Variables: {
    requestId: string;
    session: Session;
    // The request's Better Auth session, looked up once by `requestSession`.
    requestSession: Session | null | undefined;
    // Cookie consent (PRD 80, part D): set on the public tracking routes
    // when the visitor hasn't agreed, so no visitor id is handed out.
    untracked: boolean | undefined;
    // What a route adds to its own audit entry, beyond what the request
    // says: a scheduled publish a publish by hand replaced (PRD 81, part B).
    auditDetails: Record<string, unknown> | undefined;
  };
};
