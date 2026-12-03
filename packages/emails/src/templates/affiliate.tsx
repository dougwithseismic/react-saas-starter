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
  data.subject || `News from the ${brand.name} affiliate program`;

export default function Affiliate(props: TemplateProps) {
  const { data, brand } = props;
  return (
    <Layout
      brand={brand}
      preview={data.body?.split("\n")[0] ?? subject(props)}
      reason="You're in the affiliate program at"
    >
      <Title>{subject(props)}</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Words body={data.body} />
      <Action href={data.url}>Open your affiliate page</Action>
    </Layout>
  );
}

Affiliate.PreviewProps = {
  data: {
    url: "https://starter.example.com/affiliate",
    name: "Sam",
    subject: "You earned £24.00",
    body: "A customer you referred paid their invoice, so £24.00 is on its way to your balance.",
  },
  brand: previewBrand,
} satisfies TemplateProps;
