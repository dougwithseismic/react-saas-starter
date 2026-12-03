/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, Layout, Note, Paragraph, Title } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

function team(data: TemplateProps["data"]) {
  return data.organizationName || "a team";
}

export const subject = ({ data, brand }: TemplateProps) =>
  data.name
    ? `${data.name} invited you to ${team(data)} on ${brand.name}`
    : `You're invited to ${team(data)} on ${brand.name}`;

export default function Invitation({ data, brand }: TemplateProps) {
  return (
    <Layout
      brand={brand}
      preview={`Join ${team(data)} on ${brand.name}.`}
      reason="Someone invited this address at"
    >
      <Title>Join {team(data)}</Title>
      <Paragraph>
        {data.name || "Someone"} invited you to join {team(data)} on{" "}
        {brand.name}.
      </Paragraph>
      <Action href={data.url}>Accept the invitation</Action>
      <Note>If you weren't expecting it, you can ignore this email.</Note>
    </Layout>
  );
}

Invitation.PreviewProps = {
  data: {
    url: "https://starter.example.com/invitations/inv_123",
    name: "Alex Morgan",
    organizationName: "Northwind",
  },
  brand: previewBrand,
} satisfies TemplateProps;
