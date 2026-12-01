/*
 * The site's colours as the editor names them (PRD 87, part A): the
 * palette of kit/site.css (the neutrals and the primary orange, then the
 * pastel card fills) and the earlier template's names, which are aliases
 * of these, so a layer set to var(--ink) reads "Black" rather than its
 * code. Theme tokens live here, beside site.css, not in the editor. Once
 * the site's styles load (PRD 77, part B), the editor lists those instead,
 * with the names they were given.
 */

/** A colour's value and its name in the editor. */
export type Swatch = readonly [value: string, label: string];

/** What the colour menus offer. */
export const sitePalette: readonly Swatch[] = [
  ["var(--neutral)", "Black"],
  ["var(--secondary)", "Charcoal"],
  ["var(--faq)", "Graphite"],
  ["var(--dark-text)", "Text"],
  ["var(--light-text)", "Light text"],
  ["var(--grey)", "Grey"],
  ["var(--stroke)", "Stroke"],
  ["var(--card)", "Card"],
  ["var(--off-white)", "Off-white"],
  ["#ffffff", "White"],
  ["var(--primary)", "Primary"],
  ["var(--primary-2)", "Primary hover"],
  ["var(--sky)", "Sky"],
  ["var(--mint)", "Mint"],
  ["var(--rose)", "Rose"],
  ["var(--lemon)", "Lemon"],
  ["var(--peach)", "Peach"],
  ["var(--pink)", "Pink"],
  ["var(--leaf)", "Leaf"],
  ["var(--ice)", "Ice"],
  ["var(--apricot)", "Apricot"],
  ["var(--pistachio)", "Pistachio"],
  ["var(--lilac)", "Lilac"],
  ["var(--sand)", "Sand"],
  ["var(--cyan)", "Cyan"],
  ["transparent", "None"],
];

/** Older names, shown by name but not offered. */
export const siteColorAliases: readonly Swatch[] = [
  ["var(--ink)", "Black"],
  ["var(--ink-2)", "Charcoal"],
  ["var(--muted)", "Text"],
  ["var(--line)", "Stroke"],
  ["var(--line-soft)", "Stroke (soft)"],
  ["var(--fog)", "Light text"],
  ["var(--deep)", "Black"],
  ["var(--deep-2)", "Graphite"],
  ["var(--lime)", "Primary"],
  ["var(--paper)", "Card"],
  ["var(--field)", "Field"],
  ["var(--disable)", "Disabled"],
  ["var(--cream)", "Cream"],
  ["var(--linen)", "Linen"],
  ["var(--silver)", "Silver"],
  ["#fff", "White"],
];
