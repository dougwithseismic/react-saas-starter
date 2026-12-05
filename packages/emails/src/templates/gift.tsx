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

// A gift membership (PRD 121), to the person it was given to: who it's
// from, their message, and the link that redeems it.
export const subject = ({ data, brand }: TemplateProps) =>
  data.subject || `You've been given a gift on ${brand.name}`;

export default function Gift(props: TemplateProps) {
  const { data, brand } = props;
  return (
    <Layout
      brand={brand}
      preview={data.body?.split("\n")[0] ?? subject(props)}
      reason="Someone gave you a gift at"
    >
      <Title>{subject(props)}</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Words body={data.body} />
      <Action href={data.url}>Open your gift</Action>
    </Layout>
  );
}

Gift.PreviewProps = {
  data: {
    url: "https://starter.example.com/gift/0b6e2f0e.sig",
    name: "Sam",
    subject: "Alex gave you 3 months of Pro",
    body: "Alex gave you 3 months of Pro on Starter.\n\n“Happy birthday! I think you'll love the deep dives.”\n\nOpen your gift to start it whenever you like: it runs for 3 months from then, and nothing renews by itself.",
  },
  brand: previewBrand,
} satisfies TemplateProps;
