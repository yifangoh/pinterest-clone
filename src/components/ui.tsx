import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router";
import { fileUrl } from "../lib/supabase";
import type { Cover, Person, TapeName } from "../lib/types";

/* ---------------------------------------------------------------- tape */

/** A torn strip of patterned tape. Each board has its own pattern. */
export function Tape({ tape, children, className = "" }: { tape: TapeName; children?: ReactNode; className?: string }) {
  return (
    <span className={`tape tape-${tape} ${className}`}>
      {children !== undefined && <span className="tape-label">{children}</span>}
    </span>
  );
}

export function Wordmark() {
  return (
    <Link to="/" className="wordmark" aria-label="Washi, home">
      <Tape tape="yuzu">washi</Tape>
    </Link>
  );
}

/* ---------------------------------------------------------------- icons */

const paths = {
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></>,
  plus: <path d="M12 4v16M4 12h16" />,
  bell: <><path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z" /><path d="M10 21.5h4" /></>,
  home: <path d="M4 11 12 4l8 7v9h-5.5v-6h-5v6H4z" />,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4 21c.6-4.4 3.8-6.5 8-6.5s7.4 2.1 8 6.5" /></>,
  heart: <path d="M12 20S4 15 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3C20 15 12 20 12 20z" />,
  share: <><path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" /><path d="M5 13v7.5h14V13" /></>,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  close: <path d="m5 5 14 14M19 5 5 19" />,
  back: <path d="M20 12H4.5M11 5l-7 7 7 7" />,
  lock: <><path d="M5.5 11h13v9.5h-13z" /><path d="M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11" /></>,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  link: <><path d="M13.5 6H18v4.5M18 6l-8 8" /><path d="M10 7H5v12h12v-5" /></>,
  trash: <path d="M4.5 7h15M9 7V4h6v3M6.5 7l1 13.5h9l1-13.5" />,
  image: <><path d="M4 4.5h16v15H4z" /><path d="m4 16 5-5 4 4 2.5-2.5L20 17" /><circle cx="15" cy="9" r="1.2" /></>,
  tape: <path d="m3 14.5 2 1.5-1 2 2 1 .5 2L21 9.5 19 8l1-2-2-1-.5-2z" />,
};
export type IconName = keyof typeof paths;

export function Icon({ name, size = 22, filled = false }: { name: IconName; size?: number; filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

/* ---------------------------------------------------------------- people and pictures */

const AVATAR_TAPES: TapeName[] = ["indigo", "persimmon", "matcha", "yuzu", "plum", "sky"];

export function Avatar({ person, size = 36 }: { person: Person; size?: number }) {
  if (person.avatar_path) {
    return <img className="avatar" src={fileUrl("avatars", person.avatar_path)} alt="" width={size} height={size} />;
  }
  const tape = AVATAR_TAPES[[...person.id].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR_TAPES.length];
  return (
    <span className={`avatar avatar-letter tape-${tape}`} style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
      <span>{person.display_name.slice(0, 1).toUpperCase()}</span>
    </span>
  );
}

export const coverUrl = (cover: Cover) =>
  fileUrl("pins", cover.media_type === "video" && cover.poster_path ? cover.poster_path : cover.media_path);

export function Thumb({ cover }: { cover: Cover }) {
  return <img className="thumb" src={coverUrl(cover)} alt="" loading="lazy" style={{ background: cover.color }} />;
}

/* ---------------------------------------------------------------- dialog */

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => event.target === ref.current && onClose()}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/* ---------------------------------------------------------------- states */

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function LoadFailed({ what, retry }: { what: string; retry: () => void }) {
  return (
    <Empty title={`${what} didn't load`}>
      <p>{navigator.onLine ? "The connection to Washi dropped." : "You're offline. Reconnect, then try again."}</p>
      <button type="button" className="button" onClick={retry}>
        Try again
      </button>
    </Empty>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className={`field ${error ? "field-bad" : ""}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error" role="alert">{error}</span> : hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}
