import {
  AppAccountMenu,
  AppFrame,
  AppHeaderBrand,
  Badge,
  LoadingState,
} from "@shcallaway/gui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  matchPath,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import type { ApprovalList } from "@shcallaway/approvals-protocol";
import {
  api,
  setUnauthenticatedHandler,
  type SessionState,
  signOut,
  useSession,
} from "./lib/api";
import { AutoApprove } from "./pages/AutoApprove";
import { AlwaysAsk, AlwaysAskServer } from "./pages/AlwaysAsk";
import { BatchDetail } from "./pages/BatchDetail";
import { Inbox } from "./pages/Inbox";
import { Notifications } from "./pages/Notifications";
import { Passkeys } from "./pages/Passkeys";
import { Policies } from "./pages/Policies";
import { RequestDetail } from "./pages/RequestDetail";
import { SignIn } from "./pages/SignIn";

const NAV = [
  { to: "/", label: "Approvals", end: true },
  { to: "/auto-approve", label: "Approval mode" },
  { to: "/always-ask", label: "Always ask me" },
  { to: "/passkeys", label: "Passkeys" },
  { to: "/policies", label: "Policies" },
  { to: "/notifications", label: "Notifications" },
];

export function usePending(enabled = true) {
  return useQuery({
    queryKey: ["requests", "pending"],
    queryFn: () => api<ApprovalList>("/requests?status=pending"),
    refetchInterval: 15_000,
    enabled,
  });
}

function Shell() {
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const { data, isPending, isError } = useSession();
  const session = data?.session;
  const { data: pending } = usePending(Boolean(session));
  const count =
    (pending?.requests.length ?? 0) + (pending?.batches.length ?? 0);

  useEffect(() => {
    setUnauthenticatedHandler(() =>
      queryClient.setQueryData<SessionState>(["session"], (previous) => ({
        session: null,
        signInLabel: previous?.signInLabel,
      })),
    );
  }, [queryClient]);

  useEffect(() => {
    document.title = count > 0 ? `(${count}) Approvals` : "Approvals";
  }, [count]);

  if (isPending) return <LoadingState className="min-h-dvh" />;
  if (!session)
    return <SignIn label={data?.signInLabel} unavailable={isError} />;

  const nav = NAV.map((item) => ({
    ...item,
    badge:
      item.to === "/" && count > 0 ? (
        <Badge tone="warning" size="sm" className="tabular-nums">
          {count}
        </Badge>
      ) : undefined,
  }));

  return (
    <AppFrame
      brand={
        <AppHeaderBrand asChild>
          <Link to="/">Approvals</Link>
        </AppHeaderBrand>
      }
      nav={nav}
      currentPath={pathname}
      linkAs={NavLink}
      isActive={(item) =>
        // Child pages keep their section's tab: a request or batch
        // belongs to Approvals.
        item.to === "/"
          ? pathname === "/" || /^\/(r|b)(\/|$)/.test(pathname)
          : matchPath({ path: item.to ?? "/", end: false }, pathname) !== null
      }
      mobileNavTitle="Approvals"
      account={
        <AppAccountMenu
          label={session.user.email ?? session.user.name ?? "Signed in"}
          onSignOut={() => void signOut()}
        />
      }
    >
      <Outlet />
    </AppFrame>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/" element={<Inbox />} />
        <Route path="/r/:id" element={<RequestDetail />} />
        <Route path="/b/:id" element={<BatchDetail />} />
        <Route path="/auto-approve" element={<AutoApprove />} />
        <Route path="/always-ask" element={<AlwaysAsk />} />
        <Route path="/always-ask/:slug" element={<AlwaysAskServer />} />
        <Route path="/passkeys" element={<Passkeys />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route path="/policies" element={<Policies />} />
        <Route path="/policies/new" element={<Policies />} />
        <Route path="/policies/:slug" element={<Policies />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
