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

export const subject = ({ data, brand }: TemplateProps) =>
  data.subject || `News from your course on ${brand.name}`;

export default function Course(props: TemplateProps) {
  const { data, brand } = props;
  return (
    <Layout
      brand={brand}
      preview={data.body?.split("\n")[0] ?? subject(props)}
      reason="You're enrolled in a course at"
      unsubscribeUrl={data.unsubscribeUrl}
      unsubscribeLabel="Stop these reminders"
    >
      <Title>{subject(props)}</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Words body={data.body} />
      <Action href={data.url}>Go to the course</Action>
    </Layout>
  );
}

Course.PreviewProps = {
  data: {
    url: "https://starter.example.com/learn/pricing-basics",
    name: "Sam",
    subject: "Welcome to Pricing basics",
    body: "You're enrolled in Pricing basics. Start whenever you're ready: your place is kept as you go.",
  },
  brand: previewBrand,
} satisfies TemplateProps;
