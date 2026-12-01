// The two pages shown instead of the site while it isn't live (PRD 92):
// coming soon, with a waitlist and a countdown to the launch time, and
// maintenance, with the time it's back by. Neither has an address of its
// own (they live under site-status/, which no page may take); each is
// edited in the page editor like any other page.

import { comingSoonSlug, maintenanceSlug } from "../../site-status.js";
import type { TemplatePage } from "../build.js";
import { footerProps, navProps } from "../global.js";
import { email } from "./common.js";

export const comingSoonPage: TemplatePage = {
  slug: comingSoonSlug,
  title: "Coming soon",
  description:
    "Something new is on its way. Join the waitlist to hear the day it opens.",
  nav: "transparent",
  sections: [
    {
      block: "ComingSoon",
      props: {
        brand: navProps.brand,
        kicker: "Coming soon",
        title: "Something new is on its way",
        text: "We're putting the finishing touches to it. Join the waitlist and we'll email you the day it opens.",
        placeholder: "you@example.com",
        button: "Join the waitlist",
        consent:
          "One email when we launch, and nothing else. Unsubscribe in one click.",
        source: "waitlist",
        successTitle: "You're on the list",
        countdown: true,
        socials: footerProps.socials,
      },
    },
  ],
};

export const maintenancePage: TemplatePage = {
  slug: maintenanceSlug,
  title: "Back soon",
  description: "The site is down for maintenance and will be back shortly.",
  nav: "transparent",
  sections: [
    {
      block: "Maintenance",
      props: {
        brand: navProps.brand,
        kicker: "Maintenance",
        title: "We'll be back soon",
        text: "We're making some improvements, so the site is down for a little while. Thanks for bearing with us.",
        backBy: "Back by",
        link: { label: "Get in touch", href: `mailto:${email}` },
      },
    },
  ],
};
