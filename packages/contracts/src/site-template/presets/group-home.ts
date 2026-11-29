// Presets for the blocks in apps/web/src/features/site/blocks/home/ (PRD 23).
// The home page's own sections (HomeHero, ProcessSteps, TeamList, ValueMosaic,
// LogoWall, PostCards and Testimonials) stay whole blocks: they carry the
// reference's scroll-linked and staggered motion, which primitives can't.
// LetsTalk stays whole too: its card steps at the reference's 991 / 767 / 479
// tiers, which the primitives' buckets don't.
import type { Preset } from "../build.js";
import { imageCallout } from "./image-callout.js";
import { introStatement } from "./intro-statement.js";

export const homePresets: Partial<Record<string, Preset>> = {
  IntroStatement: introStatement,
  ImageCallout: imageCallout,
};
