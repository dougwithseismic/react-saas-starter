/*
 * "Built with Overlays →" (PRD 106): a quiet mark beside a feature running
 * on the page, linking to that feature's page, so seeing it is learning
 * it. Small and in the site's type; it takes the colour around it, so it
 * sits on a dark bar as well as a white page. Its name and address come
 * from the feature catalogue as the page renders, and a feature that isn't
 * live (or is gone) draws nothing. On its own between sections it sits in
 * the page's column like a footnote; inside an overlay or a layout it's
 * just the line. Feature spotting (spotting/) outlines the section a
 * mark between sections sits under.
 */

import { useNode } from "@craftjs/core";
import { featureHref, liveSummaries, liveSummary } from "@repo/contracts";
import { SiteLink, useEditing, useSite } from "../kit/editable";
import { defineBlock } from "../kit/ui";
import { Section, WRAP } from "./pages/shared";
import "./built-with.css";

export type BuiltWithProps = {
  /** The feature's key in the catalogue (`overlays`). */
  feature?: string;
  align?: "start" | "center" | "end";
};

function Mark({ feature, align }: BuiltWithProps) {
  const editing = useEditing();
  const shown = liveSummary(feature);
  if (!shown)
    return editing ? (
      <p className="site-built-with" data-align={align}>
        Choose a live feature in the panel
      </p>
    ) : null;
  return (
    <p className="site-built-with" data-align={align}>
      <SiteLink href={featureHref(shown)} data-built-with={shown.key}>
        Built with {shown.name}
        <span aria-hidden="true"> →</span>
      </SiteLink>
    </p>
  );
}

/**
 * What a section draws for visitors when it has nothing to show (a shop's
 * grid with no products): nothing they see, but a "Built with" band under
 * it goes too, so no mark names a feature over empty space, and Feature
 * spotting outlines nothing.
 */
export function NothingShown() {
  return <div hidden data-nothing-shown="" />;
}

function BuiltWithView(props: BuiltWithProps) {
  const { overlay } = useSite();
  // useNode spreads what the collector returns into its result, so the
  // answer has to be a field: a bare boolean would leave an object that's
  // always truthy, and a mark inside a section would draw as a band.
  const { top } = useNode((node) => ({ top: node.data.parent === "ROOT" }));
  // Between a page's sections, it keeps to the page's column.
  if (!top || overlay) return <Mark {...props} />;
  return (
    <Section className="site-built-with-band">
      <div className={WRAP}>
        <Mark {...props} />
      </div>
    </Section>
  );
}

export const BuiltWith = defineBlock(BuiltWithView, {
  label: "Built with",
  fields: [
    {
      type: "choice",
      key: "feature",
      label: "Feature",
      options: liveSummaries.map((feature): [string, string] => [
        feature.key,
        feature.name,
      ]),
    },
    {
      type: "choice",
      key: "align",
      label: "Align",
      options: [
        ["start", "Left"],
        ["center", "Centre"],
        ["end", "Right"],
      ],
    },
  ],
});
