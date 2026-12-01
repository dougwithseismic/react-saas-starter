import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { siteStylesOptions } from "./queries";
import { SiteStylesContext, SiteStylesSheet } from "./sheet";

/**
 * The editor draws its canvas with the draft styles (PRD 77, part B), and
 * its colour and type pickers list them. Until they load, the template's.
 */
export function DraftSiteStyles({ children }: { children: ReactNode }) {
  const { data } = useQuery(siteStylesOptions);
  const styles = data?.draft ?? null;
  return (
    <SiteStylesContext.Provider value={styles}>
      <SiteStylesSheet styles={styles} />
      {children}
    </SiteStylesContext.Provider>
  );
}
