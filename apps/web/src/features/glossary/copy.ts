// The glossary index's words, shared by the page and its head tags.
export const glossaryCopy = {
  // The page's title in search results and tabs; the heading says more.
  title: "Glossary",
  kicker: "Glossary",
  heading: "Every term we use, in plain English",
  search: "Search the glossary",
};

/** "24 terms defined in plain English, A to Z." */
export const glossaryLead = (total: number) =>
  total === 0
    ? "Plain-English definitions of the terms on this site."
    : `${total} ${total === 1 ? "term" : "terms"} defined in plain English, A to Z.`;

/** The index's own lead, which also says what the dotted links are. */
export const glossaryIntro = (total: number) =>
  total === 0
    ? glossaryLead(0)
    : `${total} ${total === 1 ? "term" : "terms"}, A to Z. Underlined terms across the site link here, with the definition a hover or tap away.`;
