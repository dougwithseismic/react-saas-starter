/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, greeting, Layout, Note, Paragraph, Title } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ brand }: TemplateProps) =>
  `Your sign-in link for ${brand.name}`;

export default function MagicLink({ data, brand }: TemplateProps) {
  return (
    <Layout
      brand={brand}
      preview="Your link to sign in. It works once."
      reason="Someone asked to sign in with this address at"
    >
      <Title>Sign in to {brand.name}</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Paragraph>Here's your link to sign in. It works once.</Paragraph>
      <Action href={data.url}>Sign in</Action>
      <Note>
        If you didn't ask for it, ignore this email: nobody can sign in without
        the link.
      </Note>
    </Layout>
  );
}

MagicLink.PreviewProps = {
  data: {
    url: "https://starter.example.com/api/auth/magic-link/verify?token=abc",
    name: "",
  },
  brand: previewBrand,
} satisfies TemplateProps;
