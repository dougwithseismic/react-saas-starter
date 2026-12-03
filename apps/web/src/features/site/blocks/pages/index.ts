import type { UserComponent } from "@craftjs/core";
import { Careers, FeatureGrid, ImageChart, StatsRow } from "./about";
import { CaseGrid, PostGrid, RelatedCards } from "./cards";
import { ChangelogFeed } from "./changelog";
import { ContactIntro } from "./contact";
import { ServiceDetail } from "./detail";
import { CaseStudy } from "./guide";
import { PageHero } from "./hero";
import { LegalText, NotFound } from "./legal";
import { PostArticle } from "./post";
import { PricingPlans } from "./pricing";
import { AffiliateProgram } from "./program";
import { StatusBoard } from "./status";
import { UiKit } from "./ui-kit";

/** The inner pages' sections, by the names in siteBlockNames. */
export const pageBlocks: Record<string, UserComponent<never>> = {
  PageHero: PageHero as UserComponent<never>,
  StatsRow: StatsRow as UserComponent<never>,
  ImageChart: ImageChart as UserComponent<never>,
  Careers: Careers as UserComponent<never>,
  FeatureGrid: FeatureGrid as UserComponent<never>,
  PricingPlans: PricingPlans as UserComponent<never>,
  ServiceDetail: ServiceDetail as UserComponent<never>,
  CaseGrid: CaseGrid as UserComponent<never>,
  CaseStudy: CaseStudy as UserComponent<never>,
  RelatedCards: RelatedCards as UserComponent<never>,
  PostGrid: PostGrid as UserComponent<never>,
  PostArticle: PostArticle as UserComponent<never>,
  ContactIntro: ContactIntro as UserComponent<never>,
  LegalText: LegalText as UserComponent<never>,
  NotFound: NotFound as UserComponent<never>,
  AffiliateProgram: AffiliateProgram as UserComponent<never>,
  ChangelogFeed: ChangelogFeed as UserComponent<never>,
  UiKit: UiKit as UserComponent<never>,
  // The status page (PRD 72).
  StatusBoard: StatusBoard as UserComponent<never>,
};
