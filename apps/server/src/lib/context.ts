import type { Auth } from "../modules/auth/auth.js";
export type Session = Auth["$Infer"]["Session"];
export type AppEnv = {
  Variables: {
    requestId: string;
    session: Session;
    // The request's Better Auth session, looked up once by `requestSession`.
    requestSession: Session | null | undefined;
  };
};
