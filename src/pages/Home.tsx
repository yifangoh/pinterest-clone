import { Link, useSearchParams } from "react-router";
import type { Feed } from "../lib/api";
import { useTitle, useTopics } from "../lib/hooks";
import { useSession } from "../lib/session";
import { TAPES } from "../lib/types";
import { Empty, Tape } from "../components/ui";
import { Wall } from "../components/Wall";

/** Pictures drawn for Washi, shown to visitors. They are part of the page, not pins. */
const PRINTS = [
  { file: "terrace", tape: "persimmon" },
  { file: "leaf", tape: "matcha" },
  { file: "citrus", tape: "yuzu" },
  { file: "ridge", tape: "indigo" },
  { file: "vases", tape: "plum" },
  { file: "boats", tape: "sky" },
] as const;

function Welcome() {
  return (
    <section className="welcome">
      <div className="welcome-words">
        <h1>Tape up what you love.</h1>
        <p>Post pictures and videos, find more like them, and keep the good ones on boards marked with their own tape.</p>
        <Link to="/join" className="button button-main button-big">
          Start a wall
        </Link>
      </div>
      <div className="welcome-wall" aria-hidden="true">
        {PRINTS.map(({ file, tape }) => (
          <figure key={file} className={`print print-${file}`}>
            <img src={`/prints/${file}.webp`} alt="" />
            <Tape tape={tape} />
          </figure>
        ))}
      </div>
    </section>
  );
}

export function Home() {
  const { me, ready } = useSession();
  const topics = useTopics();
  const [params] = useSearchParams();
  const slug = params.get("topic");
  const wantsFollowing = params.get("feed") === "following";
  const following = wantsFollowing && !!me;
  const topic = topics.find((t) => t.slug === slug);
  useTitle(topic?.name);

  const feed: Feed = following ? { kind: "following" } : slug ? { kind: "topic", slug } : { kind: "all" };
  const tabs = [
    { to: "/", label: "Everything", on: !slug && !following },
    ...(me ? [{ to: "/?feed=following", label: "Following", on: following }] : []),
    ...topics.map((t) => ({ to: `/?topic=${t.slug}`, label: t.name, on: t.slug === slug })),
  ];

  return (
    <>
      {ready && !me && !slug && <Welcome />}
      <nav className="rack" aria-label="Topics">
        {tabs.map((tab, i) => (
          <Link key={tab.to} to={tab.to} preventScrollReset aria-current={tab.on ? "page" : undefined}>
            {tab.on ? <Tape tape={TAPES[(i + 3) % TAPES.length]}>{tab.label}</Tape> : tab.label}
          </Link>
        ))}
      </nav>
      {/* Until we know who is signed in, don't flash the wrong feed. */}
      {(ready || !wantsFollowing) && (
      <Wall
        feed={feed}
        empty={
          following ? (
            <Empty title="Nobody followed yet">
              <p>Open a pin, follow whoever posted it, and their pins collect here.</p>
              <Link className="button" to="/">
                Browse everything
              </Link>
            </Empty>
          ) : (
            <Empty title={topic ? `Nothing in ${topic.name} yet` : "The wall is bare"}>
              <p>{topic ? "Post the first pin on this topic." : "Post the first picture or video and it shows up here for everyone."}</p>
              <Link className="button button-main" to="/create">
                Create pin
              </Link>
            </Empty>
          )
        }
      />
      )}
    </>
  );
}

export function Search() {
  const [params] = useSearchParams();
  const q = params.get("q")?.trim() ?? "";
  useTitle(q ? `“${q}”` : "Search");
  if (!q) {
    return (
      <Empty title="What are you after?">
        <p>Type a thing, a place or a mood in the search box above.</p>
      </Empty>
    );
  }
  return (
    <>
      <h1 className="page-title">Pins for “{q}”</h1>
      <Wall
        feed={{ kind: "search", q }}
        empty={
          <Empty title="No pins match">
            <p>Try fewer words, or a broader one.</p>
          </Empty>
        }
      />
    </>
  );
}
