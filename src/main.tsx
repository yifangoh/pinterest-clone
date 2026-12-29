import "@fontsource/dela-gothic-one/latin-400.css";
import "@fontsource/zen-kaku-gothic-new/latin-400.css";
import "@fontsource/zen-kaku-gothic-new/latin-700.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link } from "react-router";
import { RouterProvider } from "react-router/dom";
import { Shell } from "./components/Shell";
import { Empty } from "./components/ui";
import { SessionProvider, ToastProvider } from "./lib/session";
import { Activity, AuthPage, Settings, SignedIn } from "./pages/Account";
import { Create } from "./pages/Create";
import { Home, Search } from "./pages/Home";
import { BoardPage, ProfilePage } from "./pages/People";
import { PinPage } from "./pages/PinPage";

const NotFound = () => (
  <Empty title="There's nothing on this wall">
    <p>The link may be old or mistyped.</p>
    <Link className="button" to="/">
      Back to the pins
    </Link>
  </Empty>
);

const Crashed = () => (
  <Empty title="Something came unstuck">
    <p>This page hit an error. Reloading usually fixes it.</p>
    <button type="button" className="button button-main" onClick={() => location.assign("/")}>
      Reload Washi
    </button>
  </Empty>
);

const router = createBrowserRouter([
  {
    element: <Shell />,
    errorElement: <Crashed />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/search", element: <Search /> },
      { path: "/pin/:id", element: <PinPage /> },
      { path: "/board/:id", element: <BoardPage /> },
      { path: "/u/:username", element: <ProfilePage /> },
      { path: "/join", element: <AuthPage mode="join" /> },
      { path: "/login", element: <AuthPage mode="login" /> },
      { path: "/create", element: <SignedIn><Create /></SignedIn> },
      { path: "/activity", element: <SignedIn><Activity /></SignedIn> },
      { path: "/settings", element: <SignedIn><Settings /></SignedIn> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </ToastProvider>
  </StrictMode>,
);
