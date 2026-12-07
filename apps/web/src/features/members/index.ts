/*
 * Members' home's blocks (PRD 101, part A) and member profiles (part A2),
 * by the names pages store (siteBlockNames in packages/contracts).
 */
import type { UserComponent } from "@craftjs/core";
import { MembersReviews } from "../reviews/members";
import {
  MembersContinue,
  MembersCourses,
  MembersDownloads,
  MembersOffers,
  MembersWelcome,
} from "./blocks";
import { MembersEmail } from "./email";
import { MemberProfile } from "./member-profile";
import { MembersMembership } from "./membership";
import { MembersOrders } from "./orders";
import { MembersProfile } from "./profile";

export const membersBlockNames = [
  "MembersWelcome",
  "MembersContinue",
  "MembersCourses",
  "MembersDownloads",
  "MembersMembership",
  "MembersOrders",
  "MembersEmail",
  "MembersOffers",
  "MembersProfile",
  "MemberProfile",
  // Verified reviews (PRD 129): what they're asked for and what they wrote.
  "MembersReviews",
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
  MembersProfile: MembersProfile as UserComponent<never>,
  MemberProfile: MemberProfile as UserComponent<never>,
  MembersReviews: MembersReviews as UserComponent<never>,
};
