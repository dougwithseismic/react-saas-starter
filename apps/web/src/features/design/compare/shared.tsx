/*
 * A shared compare (PRD 110, part B): two sides of a page, for anyone with
 * the link, signed out, until it expires or is revoked. The link names the
 * page and its two sides; the address holds only how they're shown (the
 * mode, width, scheme, slider and opacity), so the one who opens it can
 * change those and nothing else. Never indexed, never tracked.
 */
import { previewExpiryCopy } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect } from "react";
import { PageLoading } from "../../../components/query-state";
import { PreviewFailed } from "../../site/preview";
import { compareShareOptions } from "./queries";
import {
  type CompareSearch,
  compareShareFrameSrc,
  compareSharePagePath,
  compareShareSearch,
} from "./search";
import { CompareStage, usePhone } from "./stage";
import { type CompareView, resolveCompare } from "./state";

// The return type is written out: inferring it reads the router's types,
// which include this page.
export default function SharedCompare({ token }: { token: string }): ReactNode {
  const phone = usePhone();
  const search = useSearch({ from: compareSharePagePath });
  const navigate = useNavigate({ from: compareSharePagePath });
  const share = useQuery(compareShareOptions(token));
  const view = resolveCompare(search, { phone });
  // Only how the sides are shown can change; which they are is the link's.
  const update = useCallback(
    (change: (view: CompareView) => Partial<CompareSearch>) =>
      navigate({
        search: (prev) =>
          compareShareSearch.parse({
            ...prev,
            ...change(resolveCompare(prev, { phone })),
          }),
        replace: true,
        viewTransition: false,
      }),
    [navigate, phone],
  );
  useEffect(() => {
    if (search.mode && search.width) return;
    void update(({ mode, width }) => ({ mode, width }));
  }, [search.mode, search.width, update]);

  if (share.isPending) return <PageLoading />;
  if (share.isError)
    return (
      <PreviewFailed error={share.error} retry={() => void share.refetch()} />
    );
  const { before, after } = share.data;
  return (
    <CompareStage
      view={view}
      update={update}
      phone={phone}
      title={share.data.title}
      darkMode={share.data.dark}
      actions={
        <span className="whitespace-nowrap text-(--fr-text-muted) max-lg:hidden">
          {previewExpiryCopy(share.data.expiresAt)}
        </span>
      }
      before={{
        key: "before",
        src: compareShareFrameSrc(token, "before", view.state),
        label: before.label,
      }}
      after={{
        key: "after",
        src: compareShareFrameSrc(token, "after", view.state),
        label: after.label,
      }}
    />
  );
}
