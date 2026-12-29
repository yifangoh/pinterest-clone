import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import * as api from "../lib/api";
import { ago, dropPin, refreshFeeds, plural, useLoad, useTitle, useTopics } from "../lib/hooks";
import { useGate, useSession, useToast } from "../lib/session";
import { fileUrl } from "../lib/supabase";
import type { Comment, Pin } from "../lib/types";
import { PinFields, readPinFields, type PinFieldValues } from "../components/PinFields";
import { Avatar, Dialog, Empty, Icon, LoadFailed, Tape } from "../components/ui";
import { FollowButton } from "../components/FollowButton";
import { Wall } from "../components/Wall";

export function PinPage() {
  const { id = "" } = useParams();
  const { data: pin, setData, failed, retry } = useLoad(() => api.fetchPin(id), [id]);
  useTitle(pin?.title);

  if (failed) return <LoadFailed what="This pin" retry={retry} />;
  if (pin === null) {
    return (
      <Empty title="This pin was taken down">
        <p>Whoever posted it removed it, or the link is wrong.</p>
        <Link className="button" to="/">
          Back to the wall
        </Link>
      </Empty>
    );
  }
  return (
    <>
      {pin ? <PinDetail key={pin.id} pin={pin} onChange={setData} /> : <div className="pin-page pin-loading" role="status" aria-label="Loading pin" />}
      <section className="related">
        <h2 className="page-title">More like this</h2>
        <Wall feed={{ kind: "related", pin: id }} compact empty={<p className="quiet centered">Nothing similar yet.</p>} />
      </section>
    </>
  );
}

function PinDetail({ pin, onChange }: { pin: Pin; onChange: (pin: Pin) => void }) {
  const { me, boardsFor, openSave } = useSession();
  const gate = useGate();
  const notify = useToast();
  const navigate = useNavigate();
  const topics = useTopics();
  const [liked, setLiked] = useState(false);
  const [likes, setLikes] = useState(pin.like_count);
  const [dialog, setDialog] = useState<"edit" | "delete" | "report" | null>(null);
  const on = boardsFor(pin.id);
  const mine = me?.id === pin.author.id;
  const topic = topics.find((t) => t.slug === pin.topic_slug);

  useEffect(() => {
    if (me) api.hasLiked(me.id, pin.id).then(setLiked, () => {});
  }, [me?.id, pin.id]);

  const toggleLike = () =>
    gate(async (user) => {
      const next = !liked;
      setLiked(next);
      setLikes((n) => n + (next ? 1 : -1));
      try {
        await api.setLike(user.id, pin.id, next);
      } catch (error) {
        setLiked(!next);
        setLikes((n) => n + (next ? -1 : 1));
        notify(api.explain(error, "That like didn't go through. Try again."));
      }
    });

  async function share() {
    const url = `${location.origin}/pin/${pin.id}`;
    if (navigator.share) {
      await navigator.share({ title: pin.title, url }).catch(() => {});
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      notify("Link copied");
    } catch {
      notify("Copying is blocked here. Copy the address from your browser instead.");
    }
  }

  return (
    <article className="pin-page">
      <div className="pin-media" style={{ background: pin.color }}>
        {pin.media_type === "video" ? (
          <video
            src={fileUrl("pins", pin.media_path)}
            poster={pin.poster_path ? fileUrl("pins", pin.poster_path) : undefined}
            style={{ aspectRatio: `${pin.width} / ${pin.height}` }}
            controls
            playsInline
            loop
            preload="metadata"
            aria-label={pin.alt_text || pin.title}
          />
        ) : (
          <img src={fileUrl("pins", pin.media_path)} alt={pin.alt_text || pin.title} width={pin.width} height={pin.height} />
        )}
      </div>

      <div className="pin-side">
        <div className="pin-actions">
          <button type="button" className={`icon-button counted ${liked ? "is-liked" : ""}`} onClick={toggleLike} aria-pressed={liked} aria-label={`Like, ${plural(likes, "like")}`}>
            <Icon name="heart" filled={liked} />
            {likes > 0 && likes.toLocaleString("en")}
          </button>
          <button type="button" className="icon-button" onClick={share} aria-label="Share">
            <Icon name="share" />
          </button>
          {mine ? (
            <>
              <button type="button" className="text-button" onClick={() => setDialog("edit")}>
                Edit
              </button>
              <button type="button" className="text-button" onClick={() => setDialog("delete")}>
                Delete
              </button>
            </>
          ) : (
            <button type="button" className="text-button" onClick={() => gate(() => setDialog("report"))}>
              Report
            </button>
          )}
          <button type="button" className="save-button" onClick={() => gate(() => openSave(pin))}>
            <Tape tape={on.length ? on[on.length - 1].tape : "yuzu"}>{on.length ? `On ${on[on.length - 1].name}${on.length > 1 ? ` +${on.length - 1}` : ""}` : "Save"}</Tape>
          </button>
        </div>

        <h1>{pin.title}</h1>
        {pin.description && <p className="pin-description">{pin.description}</p>}
        {pin.link_url && (
          <p>
            <a className="pin-link" href={pin.link_url} target="_blank" rel="noopener noreferrer nofollow ugc">
              {new URL(pin.link_url).hostname.replace(/^www\./, "")}
              <Icon name="link" size={17} />
            </a>
          </p>
        )}

        <div className="pin-author">
          <Link to={`/u/${pin.author.username}`} className="person">
            <Avatar person={pin.author} size={44} />
            <span>
              <strong>{pin.author.display_name}</strong>
              <span className="quiet">Posted {ago(pin.created_at)}</span>
            </span>
          </Link>
          <FollowButton person={pin.author} />
        </div>

        <p className="quiet">
          Saved {plural(pin.save_count, "time")}
          {topic && (
            <>
              {" and filed under "}
              <Link to={`/?topic=${topic.slug}`}>{topic.name}</Link>
            </>
          )}
        </p>

        <Comments pin={pin} />
      </div>

      {dialog === "edit" && (
        <EditDialog
          pin={pin}
          onClose={() => setDialog(null)}
          onSaved={(next) => {
            onChange(next);
            refreshFeeds();
            setDialog(null);
            notify("Pin updated");
          }}
        />
      )}
      {dialog === "delete" && (
        <Dialog title="Delete this pin?" onClose={() => setDialog(null)}>
          <p>It comes off every board it was saved to. This can't be undone.</p>
          <div className="row">
            <button type="button" className="button" onClick={() => setDialog(null)}>
              Keep it
            </button>
            <button
              type="button"
              className="button button-danger"
              onClick={async () => {
                try {
                  await api.deletePin(pin);
                  dropPin(pin.id);
                  notify("Pin deleted");
                  navigate(`/u/${pin.author.username}`, { replace: true });
                } catch (error) {
                  notify(api.explain(error, "The pin wasn't deleted. Try again."));
                }
              }}
            >
              Delete pin
            </button>
          </div>
        </Dialog>
      )}
      {dialog === "report" && <ReportDialog pin={pin} onClose={() => setDialog(null)} />}
    </article>
  );
}

function EditDialog({ pin, onClose, onSaved }: { pin: Pin; onClose: () => void; onSaved: (pin: Pin) => void }) {
  const [values, setValues] = useState<PinFieldValues>({
    title: pin.title,
    description: pin.description,
    alt_text: pin.alt_text,
    link_url: pin.link_url ?? "",
    topic_slug: pin.topic_slug ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof PinFieldValues, string>>>({});
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const { fields, errors } = readPinFields(values);
    setErrors(errors);
    if (!fields) return;
    setBusy(true);
    try {
      await api.updatePin(pin.id, fields);
      onSaved({ ...pin, ...fields });
    } catch (error) {
      setProblem(api.explain(error, "The changes didn't save. Try again."));
      setBusy(false);
    }
  }
  return (
    <Dialog title="Edit pin" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <PinFields values={values} errors={errors} onChange={setValues} />
        {problem && <p className="field-error" role="alert">{problem}</p>}
        <button className="button button-main" disabled={busy}>
          {busy ? "Saving" : "Save changes"}
        </button>
      </form>
    </Dialog>
  );
}

const REASONS = [
  ["spam", "It's spam"],
  ["harmful", "It's harmful or hateful"],
  ["stolen", "It's someone else's work"],
  ["other", "Something else"],
] as const;

function ReportDialog({ pin, onClose }: { pin: Pin; onClose: () => void }) {
  const { me } = useSession();
  const notify = useToast();
  return (
    <Dialog title="Report this pin" onClose={onClose}>
      <ul className="board-list">
        {REASONS.map(([reason, label]) => (
          <li key={reason}>
            <button
              type="button"
              onClick={async () => {
                try {
                  await api.reportPin(me!.id, pin.id, reason);
                  notify("Report sent");
                } catch (error) {
                  const again = error instanceof api.ApiError && error.code === "23505";
                  notify(again ? "You already reported this pin." : api.explain(error, "The report didn't send. Try again."));
                }
                onClose();
              }}
            >
              {label}
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

function Comments({ pin }: { pin: Pin }) {
  const { me } = useSession();
  const gate = useGate();
  const notify = useToast();
  const { data: comments, setData, failed, retry } = useLoad(() => api.fetchComments(pin.id), [pin.id]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    gate(async (user) => {
      setBusy(true);
      try {
        const comment = await api.addComment(user.id, pin.id, body);
        setData((old) => [...(old ?? []), comment]);
        setText("");
      } catch (error) {
        notify(api.explain(error, "The comment didn't post. Try again."));
      }
      setBusy(false);
    });
  }

  async function remove(comment: Comment) {
    try {
      await api.deleteComment(comment.id);
      setData((old) => old?.filter((c) => c.id !== comment.id));
    } catch (error) {
      notify(api.explain(error, "The comment is still there. Try deleting it again."));
    }
  }

  return (
    <section className="comments">
      <h2>{comments?.length ? plural(comments.length, "comment") : "Comments"}</h2>
      {failed && (
        <p>
          Comments didn't load.{" "}
          <button type="button" className="text-button" onClick={retry}>
            Try again
          </button>
        </p>
      )}
      <ul>
        {comments?.map((comment) => (
          <li key={comment.id}>
            <Avatar person={comment.author} size={32} />
            <div>
              <Link to={`/u/${comment.author.username}`}>{comment.author.display_name}</Link>
              <p>{comment.body}</p>
              <span className="quiet">
                {ago(comment.created_at)}
                {me && (me.id === comment.author.id || me.id === pin.author.id) && (
                  <button type="button" className="text-button" onClick={() => remove(comment)}>
                    Delete
                  </button>
                )}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <form className="comment-form" onSubmit={submit}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={comments?.length === 0 ? "Say the first word" : "Add a comment"} aria-label="Add a comment" maxLength={500} />
        <button className="button" disabled={busy || !text.trim()}>
          Post
        </button>
      </form>
    </section>
  );
}
