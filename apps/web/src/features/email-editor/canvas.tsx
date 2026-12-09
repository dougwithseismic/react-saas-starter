/*
 * What the email canvas (PRD 146) draws with: the view it shows (desktop,
 * a phone, dark mode, images off), the brand it's drawn in, and the kit the
 * server's block renderers take, here with links left as typed and cards
 * looked up as a send would. The blocks read these through context, so the
 * top bar's views and the Styles tab redraw the canvas at once.
 */
import {
  defaultEmailDesign,
  type EmailCardData,
  type EmailCardKind,
  type EmailDesign,
  emailCardKey,
  emailCardLookupResultSchema,
} from "@repo/contracts";
import { DesignedCard, type DesignKit } from "@repo/emails/canvas";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { post } from "../../lib/api";

export type EmailView = "desktop" | "phone" | "dark" | "images";

/** Each view's label, its frame's width, and what it shows. */
export const emailViews: {
  id: EmailView;
  label: string;
  width: number;
  hint: string;
}[] = [
  {
    id: "desktop",
    label: "Desktop",
    width: 720,
    hint: "As it opens on a computer: 600 px on the inbox's ground",
  },
  {
    id: "phone",
    label: "Phone",
    width: 390,
    hint: "On a phone: columns stack, one under the other",
  },
  {
    id: "dark",
    label: "Dark",
    width: 720,
    hint: "In a mail app's dark mode, with your dark colours",
  },
  {
    id: "images",
    label: "Images off",
    width: 720,
    hint: "With pictures turned off: readers see each image's alt text",
  },
];

export type EmailFrameInfo = {
  view: EmailView;
  /** The brand as it's being styled: the canvas follows each change. */
  design: EmailDesign;
  origin: string;
  siteName: string;
  /** Why it came, as this kind of email's footer says it. */
  reason: string;
  /** The footer's links: drawn, not followed. */
  links: readonly { href: string; label: string }[];
  postalAddress: string;
  /** An automation's email: a first name's slot shows as a sample. */
  personalise: boolean;
};

export const EmailFrameContext = createContext<EmailFrameInfo>({
  view: "desktop",
  design: defaultEmailDesign,
  origin: "https://example.com",
  siteName: "",
  reason: "",
  links: [],
  postalAddress: "",
  personalise: false,
});

export const useEmailFrame = () => useContext(EmailFrameContext);

/** The cards the email names, looked up; `loading` till they arrive. */
export type EmailCards = {
  cards: Record<string, EmailCardData>;
  loading: boolean;
};
export const EmailCardsContext = createContext<EmailCards>({
  cards: {},
  loading: false,
});

/**
 * The width a block has where it sits (a section's, or a column's), for
 * images and cards; and the section's padding, for its columns.
 */
export const EmailWidthContext = createContext({ padding: 32, width: 536 });

/** A picture's address made absolute against the site, as the send does. */
export function absoluteSrc(origin: string, src: string) {
  if (/^https?:\/\//i.test(src)) return src;
  return `${origin.replace(/\/$/, "")}${src.startsWith("/") ? "" : "/"}${src}`;
}

/**
 * The renderers' kit on the canvas: links as typed (the send tracks them),
 * pictures absolute, cards from the lookup, the brand's social links.
 */
export function canvasKit({
  origin,
  cards,
  design,
}: {
  origin: string;
  cards: Record<string, EmailCardData>;
  design: EmailDesign;
}): DesignKit {
  return {
    link: (raw) => raw,
    image: (src) => absoluteSrc(origin, src),
    card: (kind: EmailCardKind, ref: string, narrow: boolean) => {
      const data = cards[emailCardKey({ kind, ref })];
      if (!data) return null;
      return (
        <DesignedCard
          data={data}
          href={data.path}
          image={
            data.image
              ? { ...data.image, src: absoluteSrc(origin, data.image.src) }
              : null
          }
          narrow={narrow}
        />
      );
    },
    cardText: () => "",
    socials: design.footer.socials,
  };
}

/** The cards some keys (`kind:ref`, one per line) name, looked up. */
export function useEmailCardsLookup(keys: string): EmailCards {
  const cards = keys
    ? keys.split("\n").map((key) => {
        const at = key.indexOf(":");
        return {
          kind: key.slice(0, at) as EmailCardKind,
          ref: key.slice(at + 1),
        };
      })
    : [];
  const found = useQuery({
    queryKey: ["email-editor", "cards", keys],
    queryFn: () =>
      post("/api/admin/email/cards", emailCardLookupResultSchema, { cards }),
    enabled: cards.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  return {
    cards: found.data?.cards ?? {},
    loading: cards.length > 0 && found.isFetching && !found.data,
  };
}
