/** @jsxRuntime automatic */
/** @jsxImportSource react */
import {
  Action,
  greeting,
  Layout,
  Paragraph,
  Title,
  Words,
} from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

// A booked session (PRD 153): the confirmation, a new time, a
// cancellation, or the host's note of one. `blocks` carry when it is (in
// the booker's time zone), the meeting link and the calendar file; `url`
// is the booking's page, where it can be moved or cancelled. `title` is
// the button's words.
export const subject = ({ data, brand }: TemplateProps) =>
  data.subject || `Your booking with ${brand.name}`;

export default function Booking(props: TemplateProps) {
  const { data, brand } = props;
  return (
    <Layout
      brand={brand}
      preview={data.body?.split("\n")[0] ?? subject(props)}
      reason="A session was booked at"
    >
      <Title>{subject(props)}</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Words body={data.body} blocks={data.blocks} />
      <Action href={data.url}>{data.title || "See your booking"}</Action>
    </Layout>
  );
}

Booking.PreviewProps = {
  data: {
    url: "https://starter.example.com/bookings/abc.def",
    name: "Sam",
    subject: "You're booked: Intro call",
    body: "Your Intro call is booked. Join with the link below at the time. If your plans change, move or cancel it from your booking's page.",
    blocks: [
      {
        type: "table",
        rows: [
          ["When", "Thursday 14 January 2027, 10:00 to 10:30 (London time)"],
          ["Where", "https://meet.example.com/intro"],
        ],
        strong: 0,
      },
      {
        type: "link",
        href: "https://meet.example.com/intro",
        label: "Join the call",
      },
      {
        type: "link",
        href: "https://starter.example.com/api/bookings/abc.def/ics",
        label: "Add to your calendar",
      },
    ],
  },
  brand: previewBrand,
} satisfies TemplateProps;
