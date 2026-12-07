import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";

// Roles for Better Auth's admin plugin. Admins get only what the admin panel
// uses: banning, impersonating non-admins and revoking sessions. Creating
// users, setting passwords or emails, editing, removing and setting roles
// through Better Auth's own endpoints stay refused for everyone: they would
// skip the account deletion guard, verified email changes and the
// own-role rule in `modules/admin/service.ts`, which owns role changes.
export const adminAccessControl = createAccessControl(defaultStatements);

export const adminRoles = {
  admin: adminAccessControl.newRole({
    user: ["ban", "impersonate"],
    session: ["revoke"],
  }),
  // Reads the admin panel through the app's own routes; nothing here.
  viewer: adminAccessControl.newRole({ user: [], session: [] }),
  // Changes pages' words and pictures through the app's own routes (PRD 83,
  // part B); nothing here.
  "content-editor": adminAccessControl.newRole({ user: [], session: [] }),
  user: adminAccessControl.newRole({ user: [], session: [] }),
};
