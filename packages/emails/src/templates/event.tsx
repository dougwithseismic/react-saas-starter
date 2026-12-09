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

// An event someone registered for (PRD 147): the confirmation, reminders,
// a waitlist place, a cancellation or a new time. `blocks` carry when and
// where it is and the calendar links; `url` is their registration's page,
// where the online link shows and they can cancel.
export const subject = ({ data, brand }: TemplateProps) =>
  data.subject || `Your place at an event on ${brand.name}`;

export default function Event(props: TemplateProps) {
  const { data, brand } = props;
  return (
    <Layout
      brand={brand}
      preview={data.body?.split("\n")[0] ?? subject(props)}
      reason="You registered for an event at"
    >
      <Title>{subject(props)}</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Words body={data.body} blocks={data.blocks} />
      <Action href={data.url}>See your registration</Action>
    </Layout>
  );
}

Event.PreviewProps = {
  data: {
    url: "https://starter.example.com/events/founders-breakfast?registration=abc",
    name: "Sam",
    subject: "You're going to Founders' breakfast",
    body: "You're registered for Founders' breakfast. Your registration's page has everything, and you can cancel there if your plans change.",
    blocks: [
      {
        type: "table",
        rows: [
          ["When", "Thursday 14 January, 8:00 to 9:30 (London time)"],
          ["Where", "The Old Library, 12 High Street, Bristol"],
        ],
        strong: 0,
      },
      {
        type: "link",
        href: "https://starter.example.com/api/events/founders-breakfast/ics",
        label: "Add to your calendar",
      },
    ],
  },
  brand: previewBrand,
} satisfies TemplateProps;
