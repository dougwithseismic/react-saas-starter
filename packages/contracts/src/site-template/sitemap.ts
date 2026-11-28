// Every address in the site template, so sections link to pages that exist.
export const sitemap = {
  home: "/",
  about: "/about",
  features: "/features",
  feature: {
    authentication: "/features/authentication",
    organisations: "/features/organisations",
    billing: "/features/billing",
    affiliates: "/features/affiliates",
    adminPanel: "/features/admin-panel",
    pageEditor: "/features/page-editor",
  },
  pricing: "/pricing",
  guides: "/guides",
  guide: {
    addAPlan: "/guides/add-a-plan",
    addABlock: "/guides/add-a-page-block",
    deploy: "/guides/deploy-to-railway",
  },
  blog: "/blog",
  post: {
    affiliates: "/blog/affiliate-program-built-in",
    adminPanel: "/blog/one-admin-panel",
    pages: "/blog/pages-without-a-deploy",
  },
  contact: "/contact",
  faqs: "/contact#faqs",
  terms: "/legal/terms",
  privacy: "/legal/privacy",
  signUp: "/sign-up",
  signIn: "/sign-in",
} as const;
