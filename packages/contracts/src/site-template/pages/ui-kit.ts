// The UI kit page (PRD 108, part C2): every component the app is built
// from, drawn live by the app itself in the workshop's frames, through the
// UiKit block.
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";

export const uiKitPage: TemplatePage = {
  slug: "ui-kit",
  title: "UI kit",
  description:
    "Every component the WithSeismic Starter's app is built from, drawn live in each of its states: buttons, forms, menus, dialogs, tables, charts and more.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        title: "The UI kit,\nlive",
        text: "Every component the app is built from, drawn by the app itself. Click them, type in them, open them, and switch their states.",
      },
    },
    {
      block: "UiKit",
      props: {
        light: "Light",
        dark: "Dark",
        jump: "Jump to",
        drawing: "It draws here live on the published page.",
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};
