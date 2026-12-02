/*
 * The community's blocks (PRD 102, part A1), by the names pages store
 * (siteBlockNames in packages/contracts).
 */
import type { UserComponent } from "@craftjs/core";
import { Community } from "./block";

export const communityBlockNames = ["Community"] as const;

export const communityBlocks: Record<
  (typeof communityBlockNames)[number],
  UserComponent<never>
> = {
  Community: Community as UserComponent<never>,
};
