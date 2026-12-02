/*
 * Members' home's blocks (PRD 101, part A), by the names pages store
 * (siteBlockNames in packages/contracts).
 */
import type { UserComponent } from "@craftjs/core";
import {
  MembersContinue,
  MembersCourses,
  MembersDownloads,
  MembersOffers,
  MembersWelcome,
} from "./blocks";
import { MembersEmail } from "./email";
import { MembersMembership } from "./membership";
import { MembersOrders } from "./orders";

export const membersBlockNames = [
  "MembersWelcome",
  "MembersContinue",
  "MembersCourses",
  "MembersDownloads",
  "MembersMembership",
  "MembersOrders",
  "MembersEmail",
  "MembersOffers",
] as const;

export const membersBlocks: Record<
  (typeof membersBlockNames)[number],
  UserComponent<never>
> = {
  MembersWelcome: MembersWelcome as UserComponent<never>,
  MembersContinue: MembersContinue as UserComponent<never>,
  MembersCourses: MembersCourses as UserComponent<never>,
  MembersDownloads: MembersDownloads as UserComponent<never>,
  MembersMembership: MembersMembership as UserComponent<never>,
  MembersOrders: MembersOrders as UserComponent<never>,
  MembersEmail: MembersEmail as UserComponent<never>,
  MembersOffers: MembersOffers as UserComponent<never>,
};
