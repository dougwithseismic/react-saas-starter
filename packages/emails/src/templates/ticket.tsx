/** @jsxRuntime automatic */
/** @jsxImportSource react */

import type { TicketEmailReason } from "@repo/contracts";
import {
  Action,
  greeting,
  Layout,
  Paragraph,
  Title,
  Words,
} from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

// An attendee's tickets for an event (PRD 147, part B): one email per
// person, whoever bought them. `blocks` carry when and where, then each
// ticket's QR code and link; `url` is their (first) ticket's page. The
// same kind tells a buyer when the event sold out before their payment
// went through, and that it was refunded. Part B2b's requests and
// waitlist mails are this kind too, each with a footer true for it.
const reasons: Record<TicketEmailReason, string> = {
  bought: "Tickets were bought for you at",
  request: "You asked for tickets at",
  waitlist: "You joined an event's waitlist at",
};

export const subject = ({ data, brand }: TemplateProps) =>
  data.subject || `Your ticket from ${brand.name}`;

export default function Ticket(props: TemplateProps) {
  const { data, brand } = props;
  return (
    <Layout
      brand={brand}
      preview={data.body?.split("\n")[0] ?? subject(props)}
      reason={reasons[data.ticketReason ?? "bought"]}
    >
      <Title>{subject(props)}</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Words body={data.body} blocks={data.blocks} />
      <Action href={data.url}>{data.title || "Open your ticket"}</Action>
    </Layout>
  );
}

Ticket.PreviewProps = {
  data: {
    url: "https://starter.example.com/tickets/abc.def",
    name: "Sam",
    title: "Open your ticket",
    subject: "Your ticket for Founders' breakfast",
    body: "Here's your ticket for Founders' breakfast. Show its QR code at the door, on your phone or printed.",
    blocks: [
      {
        type: "table",
        rows: [
          ["When", "Thursday 14 January, 8:00 to 9:30 (London time)"],
          ["Where", "The Old Library, 12 High Street, Bristol"],
        ],
        strong: 0,
      },
      { type: "heading", text: "General admission · Sam Rivera" },
      {
        type: "image",
        src: "https://starter.example.com/api/tickets/abc.def/qr.gif",
        alt: "Ticket K7Q4-M2XD",
        width: 180,
      },
      { type: "paragraph", text: "Ticket K7Q4-M2XD", quiet: true },
      {
        type: "link",
        href: "https://starter.example.com/api/events/founders-breakfast/ics",
        label: "Add to your calendar",
      },
    ],
  },
  brand: previewBrand,
} satisfies TemplateProps;
