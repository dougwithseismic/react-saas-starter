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

// After an event (PRD 147, part C2), two hours after it ends: thanks for
// coming, or (to a ticket holder who wasn't let in at an event that let
// people in at the door) sorry we missed you. `blocks` carry "How was it?"
// from 1 to 5 (each a signed link to /feedback/<token>) and what's next;
// `url` is the replay when there is one, else the event's page, and
// `title` the button's words.
export const subject = ({ data, brand }: TemplateProps) =>
  data.subject || `Thanks for coming to an event at ${brand.name}`;

export default function EventFollowUp(props: TemplateProps) {
  const { data, brand } = props;
  return (
    <Layout
      brand={brand}
      preview={data.body?.split("\n")[0] ?? subject(props)}
      reason="You had a place at an event at"
    >
      <Title>{subject(props)}</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Words body={data.body} blocks={data.blocks} />
      <Action href={data.url}>{data.title || "See the event"}</Action>
    </Layout>
  );
}

EventFollowUp.PreviewProps = {
  data: {
    url: "https://starter.example.com/events/founders-breakfast",
    name: "Sam",
    subject: "Thanks for coming to Founders' breakfast",
    body: "Thanks for coming to Founders' breakfast.",
    title: "Watch the replay",
    blocks: [
      { type: "paragraph", text: "Thanks for coming to Founders' breakfast." },
      { type: "heading", text: "How was it?" },
      {
        type: "choices",
        options: [1, 2, 3, 4, 5].map((score) => ({
          label: String(score),
          href: `https://starter.example.com/feedback/abc.def?score=${score}`,
        })),
      },
      {
        type: "paragraph",
        text: "1 is poor, 5 is great. You can add a comment on the next page.",
        quiet: true,
      },
    ],
  },
  brand: previewBrand,
} satisfies TemplateProps;
