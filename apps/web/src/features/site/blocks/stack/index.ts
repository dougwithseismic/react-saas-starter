import type { UserComponent } from "@craftjs/core";
import { ClipLibrary, FeatureGroup, FeatureSplit } from "./catalogue";
import { FeatureRows } from "./feature-rows";
import { PhotoHero } from "./hero";
import {
  AgentBand,
  BadgeMarquee,
  CardGroup,
  FilmSplit,
  LaunchBand,
  PathCards,
  PhotoBand,
  PlanRates,
  QuestionStack,
  ScreenMosaic,
} from "./sections";
import { TourFilm, UsePicker } from "./uses";

/**
 * The Operator Stack's sections, by the names in siteBlockNames: the home
 * page's, and the selling pages' (PRD 133, part A).
 */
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
  FeatureSplit: FeatureSplit as UserComponent<never>,
  FeatureGroup: FeatureGroup as UserComponent<never>,
  ClipLibrary: ClipLibrary as UserComponent<never>,
  PhotoBand: PhotoBand as UserComponent<never>,
};
