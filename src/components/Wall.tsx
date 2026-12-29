import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { Feed } from "../lib/api";
import { useFeed } from "../lib/hooks";
import { useGate, useSession, useToast } from "../lib/session";
import { fileUrl } from "../lib/supabase";
import type { Pin } from "../lib/types";
import { Avatar, coverUrl, Icon, LoadFailed, Tape } from "./ui";

/** An endless, evenly packed wall of pins. */
export function Wall({ feed, empty, compact = false }: { feed: Feed; empty: ReactNode; compact?: boolean }) {
  const { pins, loaded, done, failed, load } = useFeed(feed);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loaded || done || failed) return;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && load(), { rootMargin: "1200px" });
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, [loaded, done, failed, load, pins.length]);

  if (!loaded) return failed ? <LoadFailed what="The wall" retry={load} /> : <Placeholder />;
  if (pins.length === 0) return <>{empty}</>;
  return (
    <>
      <Masonry pins={pins} compact={compact} />
      <div ref={end} />
      {failed && (
        <div className="wall-end">
          <p>{navigator.onLine ? "More pins didn't load." : "You're offline. This is the wall from your last visit."}</p>
          <button type="button" className="button" onClick={load}>
            Try again
          </button>
        </div>
      )}
    </>
  );
}

function layoutFor(width: number, compact: boolean) {
  const gap = width < 600 ? 10 : 18;
  const target = width < 600 ? 165 : compact ? 210 : 244;
  const columns = Math.max(2, Math.floor((width + gap) / (target + gap)));
  return { gap, columns, column: (width - gap * (columns - 1)) / columns };
}

const CAPTION = 58;
/** Very tall pictures are cropped on the wall and shown whole on their own page. */
const cardHeight = (pin: Pin, column: number) => Math.min(pin.height / pin.width, 2.1) * column;

/** Width inside <main>, known before the wall is drawn so going back can restore the scroll position. */
function mainWidth() {
  const main = document.getElementById("main");
  if (!main) return 0;
  const style = getComputedStyle(main);
  return main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(mainWidth);
  useLayoutEffect(() => {
    const element = ref.current!;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

function Masonry({ pins, compact }: { pins: Pin[]; compact: boolean }) {
  const { ref, width } = useWidth();
  const { gap, columns, column } = layoutFor(width, compact);

  // Cards are placed absolutely so reading and tab order stays the feed's own order.
  const { spots, height } = useMemo(() => {
    const heights = new Array<number>(columns).fill(0);
    const spots = pins.map((pin) => {
      const at = heights.indexOf(Math.min(...heights));
      const spot = { x: at * (column + gap), y: heights[at] };
      heights[at] += cardHeight(pin, column) + CAPTION + gap;
      return spot;
    });
    return { spots, height: Math.max(...heights) };
  }, [pins, columns, column, gap]);

  return (
    <div className="masonry" ref={ref} style={{ height }}>
      {width > 0 &&
        pins.map((pin, i) => (
          <PinCard
            key={pin.id}
            pin={pin}
            eager={i < columns * 2}
            style={{ width: column, transform: `translate(${spots[i].x}px, ${spots[i].y}px)` }}
            imageHeight={cardHeight(pin, column)}
          />
        ))}
    </div>
  );
}

const placeholderRatios = [1.3, 0.8, 1.5, 1, 1.25, 0.75, 1.4, 1.1, 0.9, 1.35, 1, 1.2];
function Placeholder() {
  return (
    <div className="placeholder" aria-label="Loading pins" role="status">
      {placeholderRatios.map((ratio, i) => (
        <span key={i} style={{ aspectRatio: `1 / ${ratio}` }} />
      ))}
    </div>
  );
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

function PinCard({ pin, style, imageHeight, eager }: { pin: Pin; style: React.CSSProperties; imageHeight: number; eager: boolean }) {
  const { boardsFor, lastBoard, save, openSave } = useSession();
  const gate = useGate();
  const notify = useToast();
  const [previewing, setPreviewing] = useState(false);
  const on = boardsFor(pin.id);
  const quick = lastBoard && !on.some((board) => board.id === lastBoard.id) ? lastBoard : null;

  const quickSave = () =>
    gate(async () => {
      if (!quick) return openSave(pin);
      if (await save(pin, quick)) notify(`Saved to ${quick.name}`, { label: "Change", run: () => openSave(pin) });
    });

  return (
    <article
      className={`card ${on.length ? "card-saved" : ""}`}
      style={style}
      onPointerEnter={(event) => event.pointerType === "mouse" && setPreviewing(true)}
      onPointerLeave={() => setPreviewing(false)}
    >
      <Link to={`/pin/${pin.id}`} className="card-picture" style={{ height: imageHeight, background: pin.color }}>
        <img
          src={coverUrl(pin)}
          alt={pin.alt_text || pin.title}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
        />
        {pin.media_type === "video" && previewing && (
          <video src={fileUrl("pins", pin.media_path)} autoPlay muted loop playsInline aria-hidden="true" />
        )}
        {pin.media_type === "video" && (
          <span className="card-length">{pin.duration_seconds ? clock(pin.duration_seconds) : "Video"}</span>
        )}
      </Link>

      {on.length > 0 ? (
        <button type="button" className="card-tape" onClick={() => openSave(pin)} aria-label={`On ${on.map((b) => b.name).join(", ")}. Change boards`}>
          <Tape tape={on[on.length - 1].tape}>{on[on.length - 1].name}</Tape>
        </button>
      ) : (
        <button type="button" className="card-tape card-tape-offer" onClick={quickSave} aria-label={`Save ${pin.title}${quick ? ` to ${quick.name}` : ""}`}>
          <Tape tape={quick?.tape ?? "yuzu"}>{quick ? `Save to ${quick.name}` : "Save"}</Tape>
        </button>
      )}

      <div className="card-caption">
        <Link to={`/u/${pin.author.username}`} aria-label={pin.author.display_name} className="card-author">
          <Avatar person={pin.author} size={28} />
        </Link>
        <div className="card-words">
          <Link to={`/pin/${pin.id}`} className="card-title" tabIndex={-1}>
            {pin.title}
          </Link>
          <span className="card-name">{pin.author.display_name}</span>
        </div>
        <button type="button" className="icon-button card-save" onClick={() => gate(() => openSave(pin))} aria-label={`Choose a board for ${pin.title}`}>
          <Icon name="tape" size={20} filled={on.length > 0} />
        </button>
      </div>
    </article>
  );
}
