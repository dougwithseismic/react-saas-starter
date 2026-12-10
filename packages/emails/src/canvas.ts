/*
 * What the site editor's email canvas (PRD 146) draws with: the same block
 * renderers and frame the server sends, so a block on the canvas is the
 * block in the inbox. Kept apart from the package's index, which brings
 * every template and the renderer, so the editor's chunk stays small.
 */
export {
  accentLook,
  DesignedButton,
  DesignedCard,
  DesignedColumns,
  DesignedDivider,
  DesignedHeading,
  DesignedImage,
  DesignedMessage,
  DesignedSection,
  DesignedSocialLinks,
  DesignedSpacer,
  DesignedText,
  type DesignKit,
  designedColumnCell,
  designedFooterNote,
  designedLeaf,
  designedParagraphs,
  designedParts,
  designedWidths,
} from "./designed.js";
export {
  Backdrop,
  Card,
  columnClass,
  dark,
  emailCanvasStyles,
  FooterLines,
  Logo,
  type Look,
  LookContext,
  lookOf,
  TextLink,
  useLook,
  Words,
} from "./layout.js";
