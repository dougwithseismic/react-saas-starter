/*
 * The site's language switcher (PRD 54): the languages the page on screen is
 * published in, each linking to its copy. It shows only on the public site
 * and only when the page is published in more than one language.
 */
import { siteLanguage } from "@repo/contracts";
import { SiteLink, useSite } from "./editable";

export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const { languages, language } = useSite();
  if (!languages || languages.length < 2) return null;
  return (
    <nav
      aria-label="Language"
      data-spot="languages"
      className={`flex items-center gap-3 ${className}`}
    >
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="size-4 shrink-0 opacity-70"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      >
        <circle cx="8" cy="8" r="6.4" />
        <path d="M1.6 8h12.8M8 1.6c1.8 1.9 2.7 4 2.7 6.4S9.8 12.5 8 14.4M8 1.6C6.2 3.5 5.3 5.6 5.3 8s.9 4.5 2.7 6.4" />
      </svg>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {languages.map((alternate) => {
          const known = siteLanguage(alternate.language);
          const current = alternate.language === language;
          return (
            <li key={alternate.language}>
              <SiteLink
                href={alternate.path}
                hrefLang={known?.tag ?? alternate.language}
                lang={known?.tag ?? alternate.language}
                aria-current={current ? "page" : undefined}
                className={
                  current
                    ? "text-(--lime)"
                    : "text-[#ffffffb3] transition-colors hover:text-white"
                }
              >
                {known?.native ?? alternate.language}
              </SiteLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
