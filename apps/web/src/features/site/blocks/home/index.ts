import type { UserComponent } from "@craftjs/core";
import { AboutSplit, ValueMosaic } from "./about";
import { ImageCallout, LogoWall, Testimonials } from "./callout";
import { ConsultForm, LetsTalk, PostCards } from "./contact";
import { HomeHero } from "./hero";
import { FeatureTabs, IntroStatement } from "./intro";
import { BigTicker, FaqList, ProcessSteps } from "./process";
import { ServicesGrid, StatsBars } from "./services";
import { CaseCards, TeamList } from "./team";

/** The home page's sections, by the names in siteBlockNames. */
export const homeBlocks: Record<string, UserComponent<never>> = {
  HomeHero: HomeHero as UserComponent<never>,
  IntroStatement: IntroStatement as UserComponent<never>,
  FeatureTabs: FeatureTabs as UserComponent<never>,
  ServicesGrid: ServicesGrid as UserComponent<never>,
  StatsBars: StatsBars as UserComponent<never>,
  AboutSplit: AboutSplit as UserComponent<never>,
  ValueMosaic: ValueMosaic as UserComponent<never>,
  TeamList: TeamList as UserComponent<never>,
  CaseCards: CaseCards as UserComponent<never>,
  ProcessSteps: ProcessSteps as UserComponent<never>,
  BigTicker: BigTicker as UserComponent<never>,
  FaqList: FaqList as UserComponent<never>,
  ImageCallout: ImageCallout as UserComponent<never>,
  Testimonials: Testimonials as UserComponent<never>,
  LogoWall: LogoWall as UserComponent<never>,
  ConsultForm: ConsultForm as UserComponent<never>,
  PostCards: PostCards as UserComponent<never>,
  LetsTalk: LetsTalk as UserComponent<never>,
};
