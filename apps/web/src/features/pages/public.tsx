import { Editor, Frame } from "@craftjs/core";
import { publicPageSchema } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useEffect } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { api } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { resolver } from "../editor/blocks";

function descriptionTag() {
  let meta = document.querySelector<HTMLMetaElement>(
    'meta[name="description"]',
  );
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "description";
    document.head.append(meta);
  }
  return meta;
}

/** A published page, rendered read-only from the same blocks as the editor. */
export default function PublicPage() {
  const { slug } = useParams({ from: "/p/$slug" });
  const page = useQuery({
    queryKey: ["public-page", slug],
    queryFn: ({ signal }) =>
      api(`/api/pages/${encodeURIComponent(slug)}`, publicPageSchema, signal),
    retry: (count, error) =>
      !(error instanceof ApiError && error.status === 404) && count < 2,
  });
  useEffect(() => {
    if (!page.data) return;
    const meta = descriptionTag();
    const previous = { title: document.title, description: meta.content };
    document.title = page.data.title;
    meta.content = page.data.description;
    return () => {
      document.title = previous.title;
      meta.content = previous.description;
    };
  }, [page.data]);
  if (page.isPending) return <Loading />;
  if (page.isError) {
    const missing = page.error instanceof ApiError && page.error.status === 404;
    return (
      <main id="main-content" className="page">
        {missing ? (
          <>
            <h1>Page not found</h1>
            <Link to="/">Return home</Link>
          </>
        ) : (
          <QueryError error={page.error} retry={() => page.refetch()} />
        )}
      </main>
    );
  }
  return (
    <main id="main-content">
      <Editor resolver={resolver} enabled={false}>
        <Frame data={JSON.stringify(page.data.content)} />
      </Editor>
    </main>
  );
}
