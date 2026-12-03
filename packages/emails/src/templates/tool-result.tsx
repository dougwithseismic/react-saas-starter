/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, Layout, Paragraph, Title } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ data }: TemplateProps) =>
  data.title ? `Your result: ${data.title}` : "Your result";

export default function ToolResult({ data, brand }: TemplateProps) {
  return (
    <Layout
      brand={brand}
      preview="Your result, saved for whenever you need it."
      reason="You asked for this result at"
      unsubscribeUrl={data.unsubscribeUrl}
    >
      <Title>{data.title || "Your result"}</Title>
      <Paragraph>Here's your result, saved for whenever you need it.</Paragraph>
      <Action href={data.url}>See your result</Action>
    </Layout>
  );
}

ToolResult.PreviewProps = {
  data: {
    url: "https://starter.example.com/tools/roi-calculator?q=abc",
    name: "",
    title: "ROI calculator",
    unsubscribeUrl: "https://starter.example.com/email/unsubscribe?token=abc",
  },
  brand: previewBrand,
} satisfies TemplateProps;
