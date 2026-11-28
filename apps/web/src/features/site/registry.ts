/*
 * Every section block of the site, by the name pages store (siteBlockNames in
 * packages/contracts). The editor and the public renderer resolve these on
 * top of the basic blocks.
 */
import type { UserComponent } from "@craftjs/core";
import {
  type BlockSpec,
  type SiteBlockName,
  siteTemplate,
} from "@repo/contracts";
import { AnswerCards } from "../answers/block";
import { EmailSignup, GatedDownload } from "./blocks/audience";
import { BookCall } from "./blocks/book-call";
import { SiteFooter, SiteNav } from "./blocks/global";
import { homeBlocks } from "./blocks/home";
import { pageBlocks } from "./blocks/pages";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/rethink-sans";
import "./kit/site.css";

export const siteResolver: Record<string, UserComponent<never>> = {
  SiteNav: SiteNav as UserComponent<never>,
  SiteFooter: SiteFooter as UserComponent<never>,
  ...homeBlocks,
  ...pageBlocks,
  BookCall: BookCall as UserComponent<never>,
  // Answers library (PRD 34)
  AnswerCards: AnswerCards as UserComponent<never>,
  EmailSignup: EmailSignup as UserComponent<never>,
  GatedDownload: GatedDownload as UserComponent<never>,
};

function find(specs: BlockSpec[], name: string): BlockSpec | undefined {
  for (const spec of specs) {
    if (spec.block === name) return spec;
    const inner = spec.children && find(spec.children, name);
    if (inner) return inner;
  }
  return undefined;
}

/** The content a section starts with when added from the Insert tab: the template's. */
export function templateProps(name: SiteBlockName): Record<string, unknown> {
  for (const page of siteTemplate) {
    const spec = find(page.sections, name);
    if (spec) return structuredClone(spec.props ?? {});
  }
  return {};
}
