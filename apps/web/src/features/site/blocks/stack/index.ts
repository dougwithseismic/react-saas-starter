import type { UserComponent } from "@craftjs/core";
import { FeatureRows } from "./feature-rows";
import { PhotoHero } from "./hero";
import {
  AgentBand,
  BadgeMarquee,
  CardGroup,
  FilmSplit,
  LaunchBand,
  PathCards,
  PlanRates,
  QuestionStack,
  ScreenMosaic,
} from "./sections";
import { TourFilm, UsePicker } from "./uses";

/** The Operator Stack's home sections, by the names in siteBlockNames. */
export const stackBlocks: Record<string, UserComponent<never>> = {
  PhotoHero: PhotoHero as UserComponent<never>,
  PathCards: PathCards as UserComponent<never>,
  BadgeMarquee: BadgeMarquee as UserComponent<never>,
  CardGroup: CardGroup as UserComponent<never>,
  FilmSplit: FilmSplit as UserComponent<never>,
  PlanRates: PlanRates as UserComponent<never>,
  AgentBand: AgentBand as UserComponent<never>,
  LaunchBand: LaunchBand as UserComponent<never>,
  ScreenMosaic: ScreenMosaic as UserComponent<never>,
  QuestionStack: QuestionStack as UserComponent<never>,
  TourFilm: TourFilm as UserComponent<never>,
  UsePicker: UsePicker as UserComponent<never>,
  FeatureRows: FeatureRows as UserComponent<never>,
};
