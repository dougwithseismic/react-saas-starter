import type { EmailBrand, EmailData } from "@repo/contracts";

export type TemplateProps = { data: EmailData; brand: EmailBrand };

/** The brand the previews show. */
export const previewBrand: EmailBrand = {
  name: "React SaaS Starter",
  origin: "https://starter.example.com",
};
