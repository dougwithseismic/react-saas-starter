/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, Layout, Title, Words } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ data, brand }: TemplateProps) =>
  data.subject || `A notice from ${brand.name}`;

export default function Notice(props: TemplateProps) {
  const { data, brand } = props;
  return (
    <Layout
      brand={brand}
      preview={data.body?.split("\n")[0] ?? subject(props)}
      reason="Sent from"
    >
      <Title>{subject(props)}</Title>
      <Words body={data.body} html={data.html} blocks={data.blocks} />
      <Action href={data.url}>Open in {brand.name}</Action>
    </Layout>
  );
}

Notice.PreviewProps = {
  data: {
    url: "https://starter.example.com/admin/experiments",
    name: "Sam",
    subject: "2 experiments need a look",
    body: "Pricing headline: variant B is ahead with 96% confidence.\nOnboarding checklist: no visits in 7 days.",
  },
  brand: previewBrand,
} satisfies TemplateProps;
