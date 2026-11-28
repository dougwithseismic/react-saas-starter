// Presets for the blocks in apps/web/src/features/site/blocks/home/ (PRD 23).
// HomeHero, AboutSplit and ServicesGrid stay blocks: the hero's highlight
// card rotates on a timer, AboutSplit's image drifts with the scroll, and the
// service cards change a child on the card's hover.
import type { Preset } from "../build.js";
import { imageCallout } from "./image-callout.js";
import { introStatement } from "./intro-statement.js";
import { letsTalk } from "./lets-talk.js";
import { postCards } from "./post-cards.js";
import { processSteps } from "./process-steps.js";
import { valueMosaic } from "./value-mosaic.js";

export const homePresets: Partial<Record<string, Preset>> = {
  IntroStatement: introStatement,
  ValueMosaic: valueMosaic,
  ProcessSteps: processSteps,
  ImageCallout: imageCallout,
  PostCards: postCards,
  LetsTalk: letsTalk,
};
