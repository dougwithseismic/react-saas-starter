/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, Layout, Note, Paragraph, Title } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ brand }: TemplateProps) =>
  `Confirm your subscription to ${brand.name}`;

export default function ConfirmSubscription({ data, brand }: TemplateProps) {
  return (
    <Layout
      brand={brand}
      preview="One click and you're on the list."
      reason="This address was entered at"
      unsubscribeUrl={data.unsubscribeUrl}
    >
      <Title>Confirm your subscription</Title>
      <Paragraph>
        Confirm you'd like email from {brand.name} and you're on the list.
      </Paragraph>
      <Action href={data.url}>Confirm subscription</Action>
      <Note>
        If you didn't sign up, ignore this email and you won't hear from us.
      </Note>
    </Layout>
  );
}

ConfirmSubscription.PreviewProps = {
  data: {
    url: "https://starter.example.com/email/confirm?token=abc",
    name: "",
    unsubscribeUrl: "https://starter.example.com/email/unsubscribe?token=abc",
  },
  brand: previewBrand,
} satisfies TemplateProps;
