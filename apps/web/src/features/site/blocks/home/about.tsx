/*
 * AboutSplit and ValueMosaic. AboutSplit takes the reference contact page's
 * split: a text column beside an image in a 1px-bordered frame, 8px corners,
 * that shrinks into place (a-80, from 1.3 over 1s); the checklist uses the
 * pricing cards' square dots, and any features sit under it as the service
 * page's "Why this service matters" row (a pastel icon tile, a Tanker name,
 * a line of text). ValueMosaic: the dark "Why choose" section, four pastel
 * cards with a dark icon tile.
 */

import {
  type Tone as BrandTone,
  toneField as brandToneField,
  toneOf as brandToneOf,
  Wipe,
} from "../../kit/brand";
import { EImage, ELink, EText, Reveal } from "../../kit/editable";
import { FeatureIconView } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import { checksField, textField, titleField } from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };

/* ------------------------------------------------------------------ */

export type AboutSplitProps = {
  image?: Image;
  title?: string;
  text?: string;
  primary?: Link;
  secondary?: Link;
  checks?: { text?: string }[];
  features?: {
    icon?: string;
    title?: string;
    text?: string;
    tone?: string;
  }[];
};

// The service page's icon tiles: pink, leaf, cyan, then the brand orange.
const featureTones: BrandTone[] = ["pink", "leaf", "cyan", "peach"];

function AboutSplitView({ checks = [], features = [] }: AboutSplitProps) {
  return (
    <Block className="home-split">
      <div className="site-wrap">
        <div className="home-split-grid">
          <Reveal className="home-split-text">
            <EText
              path="title"
              as="h2"
              multiline
              className="home-split-title t-h3"
            />
            <EText
              path="text"
              as="p"
              multiline
              className="home-split-body t-lg"
            />
            <div className="home-split-actions">
              <ELink path="primary" variant="dark" className="home-split-btn" />
              <ELink
                path="secondary"
                variant="outline-dark"
                className="home-split-btn"
              />
            </div>
            {checks.length > 0 && (
              <ul className="home-split-checks">
                {checks.map((_, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: checklist points have no ids
                  <li key={i} className="home-split-check">
                    <span aria-hidden="true" className="home-split-dot" />
                    <EText path={`checks.${i}.text`} className="t-body" />
                  </li>
                ))}
              </ul>
            )}
          </Reveal>
          <div className="home-split-media">
            <Reveal kind="grow" className="home-split-shrink">
              <EImage path="image" className="home-split-img" />
            </Reveal>
          </div>
        </div>
        {features.length > 0 && (
          <div className="home-split-features">
            {features.map((feature, i) => (
              <Reveal
                // biome-ignore lint/suspicious/noArrayIndexKey: features have no ids
                key={i}
                delay={Math.min(i, 3) * 0.2}
                className="home-split-feature"
              >
                <span
                  className="home-split-ficon"
                  data-tone={brandToneOf(
                    feature.tone,
                    featureTones[i % featureTones.length] ?? "pink",
                  )}
                >
                  <FeatureIconView name={feature.icon ?? "layers"} size={24} />
                </span>
                <EText
                  path={`features.${i}.title`}
                  as="h3"
                  className="home-split-fname t-h5"
                />
                <EText
                  path={`features.${i}.text`}
                  as="p"
                  multiline
                  className="home-split-ftext t-body"
                />
              </Reveal>
            ))}
          </div>
        )}
      </div>
    </Block>
  );
}

export const AboutSplit = defineBlock(AboutSplitView, {
  label: "About split",
  fields: [
    { type: "image", key: "image", label: "Image" },
    titleField,
    textField(),
    { type: "link", key: "primary", label: "Main button" },
    { type: "link", key: "secondary", label: "Second button" },
    checksField(),
    {
      type: "list",
      key: "features",
      label: "Features",
      title: "title",
      fields: [
        { type: "icon", key: "icon", label: "Icon" },
        { type: "text", key: "title", label: "Title" },
        textField(),
        brandToneField("tone", "Tile colour"),
      ],
      make: () => ({
        icon: "layers",
        title: "New feature",
        text: "What it does.",
      }),
      max: 4,
    },
  ],
});

/* ------------------------------------------------------------------ */

export type ValueMosaicProps = {
  title?: string;
  cards?: { icon?: string; title?: string; text?: string; tone?: string }[];
};

// The reference's four "why choose" cards: sky, mint, rose and lemon.
const chooseTones: BrandTone[] = ["sky", "mint", "rose", "lemon"];

/**
 * ValueMosaic: the reference's dark "Why choose" band. A centred heading wiped
 * in on near-black over four pastel cards, each with a dark icon square, a
 * name and a line of text, sliding in 0.2s apart.
 */
function ValueMosaicView({ cards = [] }: ValueMosaicProps) {
  return (
    <Block className="home-choose">
      <div className="site-wrap">
        <div className="home-choose-head">
          <Wipe wipe="var(--neutral)">
            <EText
              path="title"
              as="h2"
              multiline
              className="home-choose-title t-h2"
            />
          </Wipe>
        </div>
        <div className="home-choose-grid">
          {cards.slice(0, 8).map((card, i) => (
            <Reveal
              // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
              key={i}
              delay={(i % 4) * 0.2}
              className="home-choose-cell"
            >
              <div
                className="home-choose-card"
                data-tone={brandToneOf(card.tone, chooseTones[i % 4] ?? "sky")}
              >
                <span aria-hidden="true" className="home-choose-icon">
                  <FeatureIconView name={card.icon ?? "layers"} size={32} />
                </span>
                <div className="home-choose-wrap">
                  <EText
                    path={`cards.${i}.title`}
                    as="h3"
                    className="home-choose-name t-h5"
                  />
                  <EText
                    path={`cards.${i}.text`}
                    as="p"
                    multiline
                    className="home-choose-text t-body"
                  />
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </Block>
  );
}

export const ValueMosaic = defineBlock(ValueMosaicView, {
  label: "Why choose",
  fields: [
    titleField,
    {
      type: "list",
      key: "cards",
      label: "Cards",
      title: "title",
      fields: [
        { type: "icon", key: "icon", label: "Icon" },
        { type: "text", key: "title", label: "Title" },
        textField(),
        brandToneField("tone", "Colour"),
      ],
      make: () => ({
        icon: "sparkles",
        title: "New reason",
        text: "Why it matters.",
        tone: "sky",
      }),
      max: 8,
    },
  ],
});
