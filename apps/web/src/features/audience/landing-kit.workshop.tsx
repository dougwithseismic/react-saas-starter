/*
 * The email links' pages in the workshop (PRD 108, part C1): the card on
 * white under the way back to the site, and the pieces each page puts in
 * it (the icon tile, the title, the text, the spinner while the link's
 * token is sent). The pieces sit in the site's scope, as the card has them.
 */
import { workshop } from "@repo/ui/workshop";
import { BarChart3, Check, MailX } from "lucide-react";
import { onSiteInset } from "../design/feature-frames";
import {
  Address,
  Broken,
  Mark,
  Shell,
  Text,
  Title,
  Working,
} from "./landing-kit";

export default {
  Shell: workshop(Shell, {
    states: {
      default: {
        children: (
          <>
            <Mark
              icon={<Check size={18} strokeWidth={2.5} />}
              fill="var(--leaf)"
            />
            <Title>You're subscribed</Title>
            <Text>The next issue lands in your inbox.</Text>
          </>
        ),
      },
      working: {
        children: <Working>Counting your vote…</Working>,
      },
    },
  }),
  Mark: workshop(Mark, {
    frame: onSiteInset,
    states: {
      default: {
        icon: <Check size={18} strokeWidth={2.5} />,
        fill: "var(--leaf)",
      },
      poll: { icon: <BarChart3 size={18} />, fill: "var(--sky)" },
      unsubscribed: { icon: <MailX size={18} />, fill: "var(--rose)" },
    },
  }),
  Title: workshop(Title, {
    frame: onSiteInset,
    states: {
      default: { children: "Thanks, your vote is in" },
      long: {
        children: "This link doesn't work any more, so nothing was changed",
      },
    },
  }),
  Text: workshop(Text, {
    frame: onSiteInset,
    states: {
      default: {
        children:
          "From “Spring pricing notes”. You can change your answer here until the poll closes.",
      },
    },
  }),
  Working: workshop(Working, {
    frame: onSiteInset,
    states: { default: { children: "Confirming your address…" } },
  }),
  Address: workshop(Address, {
    frame: onSiteInset,
    states: {
      default: { children: "ada@example.com" },
      long: { children: "a.very.long.address.for.a.narrow.card@example.co.uk" },
    },
  }),
  // A link that doesn't work: no error is a missing token, a 404 the same.
  Broken: workshop(Broken, {
    frame: onSiteInset,
    states: {
      default: { error: null, what: "stop these messages" },
      failed: {
        error: new Error("That didn't work. Check your connection."),
        what: "answer",
      },
    },
  }),
};
