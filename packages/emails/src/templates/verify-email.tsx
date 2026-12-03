/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, greeting, Layout, Note, Paragraph, Title } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ brand }: TemplateProps) =>
  `Confirm your email for ${brand.name}`;

export default function VerifyEmail({ data, brand }: TemplateProps) {
  return (
    <Layout
      brand={brand}
      preview="One click to finish setting up your account."
      reason="This address was used to sign up at"
    >
      <Title>Confirm your email address</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Paragraph>
        Confirm this address to finish setting up your {brand.name} account.
      </Paragraph>
      <Action href={data.url}>Confirm email</Action>
      <Note>If you didn't sign up, ignore this email.</Note>
    </Layout>
  );
}

VerifyEmail.PreviewProps = {
  data: {
    url: "https://starter.example.com/api/auth/verify-email?token=abc",
    name: "Sam",
  },
  brand: previewBrand,
} satisfies TemplateProps;
