/*
 * Your custom web screens (PRD 183). This file belongs to your app: upstream
 * upgrades never overwrite it.
 *
 * Register custom Admin pages under `/admin/app/<slug>` (automatically shown
 * in the Admin sidebar under "App") and custom Member App pages under
 * `/app/<slug>` — without editing `router.tsx` or `nav.ts`.
 *
 * Example:
 *   import { FolderKanban } from "lucide-react";
 *   import { defineWebApp } from "../features/app-extensions/define";
 *   import { ProjectsAdminPage } from "./projects-admin";
 *   import { ProjectsAppPage } from "./projects-app";
 *
 *   export default defineWebApp({
 *     adminPages: [
 *       {
 *         slug: "projects",
 *         label: "Projects",
 *         icon: FolderKanban,
 *         component: ProjectsAdminPage,
 *       },
 *     ],
 *     appPages: [
 *       {
 *         slug: "projects",
 *         title: "Projects",
 *         component: ProjectsAppPage,
 *       },
 *     ],
 *   });
 */
import { defineWebApp } from "../features/app-extensions/define";

export const buyerWebApp = defineWebApp({
  adminPages: [],
  appPages: [],
});

export default buyerWebApp;
