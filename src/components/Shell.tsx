import { useEffect, useState, type FormEvent } from "react";
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate, useSearchParams } from "react-router";
import { useSession } from "../lib/session";
import { SaveDialog } from "./boards";
import { Avatar, Icon, Wordmark } from "./ui";

function SearchBox() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const active = pathname === "/search" ? (params.get("q") ?? "") : "";
  const [text, setText] = useState(active);
  useEffect(() => setText(active), [active]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const q = text.trim();
    if (q) navigate(`/search?q=${encodeURIComponent(q)}`);
    (document.activeElement as HTMLElement | null)?.blur();
  }
  return (
    <form className="search" role="search" onSubmit={submit}>
      <Icon name="search" size={20} />
      <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search pins" aria-label="Search pins" enterKeyHint="search" maxLength={100} />
    </form>
  );
}

export function Shell() {
  const { me, ready, unread } = useSession();
  const bell = (
    <span className="bell">
      <Icon name="bell" />
      {unread > 0 && <span className="bell-dot" />}
    </span>
  );
  const activityLabel = unread > 0 ? `Activity, ${unread} new` : "Activity";

  return (
    <>
      <a className="skip" href="#main">
        Skip to the pins
      </a>
      <header className="top">
        <Wordmark />
        <SearchBox />
        <nav className="top-nav" aria-label="Main">
          {me ? (
            <>
              <Link to="/create" className="button button-main">
                Create pin
              </Link>
              <NavLink to="/activity" className="icon-button" aria-label={activityLabel}>
                {bell}
              </NavLink>
              <NavLink to={`/u/${me.username}`} className="top-me" aria-label="Your profile">
                <Avatar person={me} size={38} />
              </NavLink>
            </>
          ) : (
            ready && (
              <>
                <Link to="/login" className="button">
                  Log in
                </Link>
                <Link to="/join" className="button button-main">
                  Sign up
                </Link>
              </>
            )
          )}
        </nav>
      </header>

      <main id="main">
        <Outlet />
      </main>

      {me && (
        <nav className="tabs" aria-label="Main">
          <NavLink to="/" end>
            <Icon name="home" />
            Home
          </NavLink>
          <NavLink to="/create">
            <Icon name="plus" />
            Create
          </NavLink>
          <NavLink to="/activity" aria-label={activityLabel}>
            {bell}
            Activity
          </NavLink>
          <NavLink to={`/u/${me.username}`}>
            <Icon name="person" />
            You
          </NavLink>
        </nav>
      )}
      <SaveDialog />
      <ScrollRestoration />
    </>
  );
}
