/*
 * The form's own colours (forms.css) as the editor names them (PRD 87, part
 * A). They follow the form's tone, light or dark, so a screen designed with
 * them reads on either; the screen editor offers them before the site's.
 */
import type { Swatch } from "../site/kit/palette";

export const formPalette: readonly Swatch[] = [
  ["var(--fm-ink)", "Form text"],
  ["var(--fm-muted)", "Form muted text"],
  ["var(--fm-faint)", "Form faint text"],
  ["var(--fm-line)", "Form line"],
  ["var(--fm-mark)", "Form accent"],
  ["var(--fm-mark-ink)", "On form accent"],
];
