/*
 * Who may open an admin screen, kept apart from the admin shell: the router
 * imports this for every admin route, so it lands in the app's entry, which
 * every visitor's first page loads. The shell and ⌘K load with the screen.
 */
import { isContentEditor, opensAdmin } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { Optional } from "../../components/optional";
import { Loading } from "../../components/query-state";
import { sessionOptions } from "../auth/queries";

const AdminSearch = lazy(() => import("./search-menu"));

export function AdminRefusal() {
  return (
    <main
      id="main-content"
      className="grid h-dvh place-content-center gap-2.5 bg-panel text-center"
    >
      <h1 className="font-[550] text-[16px]">Admins only</h1>
      <p className="text-muted-foreground">
        Your account can't open the admin panel.
      </p>
      <Link to="/account" className="mx-auto">
        Back to your account
      </Link>
    </main>
  );
}

// The admin and viewer roles decide who sees this; the server checks it on
// every call and refuses a viewer's changes. A content editor (PRD 83, part
// B) gets in only where `contentEditors` says so: the admin shell, which
// shows them Pages and Media, and the page editor. `search` brings the
// admin's ⌘K and `?find=` to a full-window view outside the shell (an
// editor).
export function AdminGate({
  children,
  contentEditors = false,
  search = false,
}: {
  children: React.ReactNode;
  contentEditors?: boolean;
  search?: boolean;
}) {
  const session = useQuery(sessionOptions);
  if (session.isPending) return <Loading />;
  const role = session.data?.user.role;
  if (!(contentEditors && isContentEditor(role)) && !opensAdmin(role))
    return <AdminRefusal />;
  if (!search) return children;
  return (
    <>
      {children}
      <Optional>
        <Suspense fallback={null}>
          <AdminSearch />
        </Suspense>
      </Optional>
    </>
  );
}
