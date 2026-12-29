import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import * as api from "../lib/api";
import { refreshFeeds, plural, useLoad, useTitle } from "../lib/hooks";
import { useSession, useToast } from "../lib/session";
import { BoardForm, BoardTile } from "../components/boards";
import { FollowButton } from "../components/FollowButton";
import { Avatar, Dialog, Empty, Icon, LoadFailed, Tape } from "../components/ui";
import { Wall } from "../components/Wall";

export function ProfilePage() {
  const { username = "" } = useParams();
  const { me, refreshSaves } = useSession();
  const notify = useToast();
  const [params] = useSearchParams();
  const showPins = params.get("show") === "pins";
  const { data: person, setData, failed, retry } = useLoad(() => api.fetchProfile(username), [username]);
  const boards = useLoad(() => (person ? api.fetchBoards(person.id) : Promise.resolve([])), [person?.id, me?.id]);
  const [adding, setAdding] = useState(false);
  useTitle(person?.display_name);

  if (failed) return <LoadFailed what="This profile" retry={retry} />;
  if (person === undefined) return <div className="page-loading" role="status" aria-label="Loading profile" />;
  if (person === null) {
    return (
      <Empty title={`Nobody is called ${username}`}>
        <p>They may have changed their username.</p>
        <Link className="button" to="/">
          Back to the wall
        </Link>
      </Empty>
    );
  }
  const mine = me?.id === person.id;

  return (
    <>
      <header className="profile">
        <Avatar person={person} size={104} />
        <div>
          <h1>{person.display_name}</h1>
          <p className="quiet">@{person.username}</p>
          {person.bio && <p className="profile-bio">{person.bio}</p>}
          <p>
            {plural(person.follower_count, "follower")}, following {person.following_count.toLocaleString("en")}
          </p>
        </div>
        <div className="row">
          {mine ? (
            <>
              <button type="button" className="button" onClick={() => setAdding(true)}>
                New board
              </button>
              <Link className="button" to="/settings">
                Settings
              </Link>
            </>
          ) : (
            <FollowButton
              person={person}
              onChange={(on) => setData((old) => old && { ...old, follower_count: old.follower_count + (on ? 1 : -1) })}
            />
          )}
        </div>
      </header>

      <nav className="rack" aria-label={`${person.display_name}'s things`}>
        <Link to={`/u/${person.username}`} preventScrollReset aria-current={!showPins ? "page" : undefined}>
          {showPins ? "Boards" : <Tape tape="yuzu">Boards</Tape>}
        </Link>
        <Link to={`/u/${person.username}?show=pins`} preventScrollReset aria-current={showPins ? "page" : undefined}>
          {showPins ? <Tape tape="sky">Pins posted</Tape> : "Pins posted"}
        </Link>
      </nav>

      {showPins ? (
        <Wall
          feed={{ kind: "author", id: person.id }}
          empty={
            <Empty title={mine ? "You haven't posted yet" : "No pins posted yet"}>
              {mine && (
                <Link className="button button-main" to="/create">
                  Create pin
                </Link>
              )}
            </Empty>
          }
        />
      ) : boards.failed ? (
        <LoadFailed what="The boards" retry={boards.retry} />
      ) : boards.data?.length === 0 ? (
        <Empty title={mine ? "No boards yet" : "No public boards yet"}>
          {mine && (
            <>
              <p>A board holds pins you want to keep together. Give it a tape and start saving.</p>
              <button type="button" className="button button-main" onClick={() => setAdding(true)}>
                New board
              </button>
            </>
          )}
        </Empty>
      ) : (
        <div className="board-grid">{boards.data?.map((board) => <BoardTile key={board.id} board={board} />)}</div>
      )}

      {adding && me && (
        <Dialog title="New board" onClose={() => setAdding(false)}>
          <BoardForm
            submitLabel="Create board"
            onSubmit={async (input) => {
              await api.createBoard(me.id, input);
              setAdding(false);
              notify(`${input.name} created`);
              boards.retry();
              refreshSaves().catch(() => {});
            }}
          />
        </Dialog>
      )}
    </>
  );
}

export function BoardPage() {
  const { id = "" } = useParams();
  const { me, refreshSaves } = useSession();
  const notify = useToast();
  const navigate = useNavigate();
  // Reloads when someone signs in, because a secret board only opens for its owner.
  const { data: board, setData, failed, retry } = useLoad(() => api.fetchBoard(id), [id, me?.id]);
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  useTitle(board?.name);

  if (failed) return <LoadFailed what="This board" retry={retry} />;
  if (board === undefined) return <div className="page-loading" role="status" aria-label="Loading board" />;
  if (board === null) {
    return (
      <Empty title="This board isn't available">
        <p>It was deleted, or its owner keeps it secret.</p>
        <Link className="button" to="/">
          Back to the wall
        </Link>
      </Empty>
    );
  }
  const mine = me?.id === board.owner.id;

  return (
    <>
      <header className="board-head">
        <Tape tape={board.tape} />
        <h1>{board.name}</h1>
        {board.description && <p>{board.description}</p>}
        <div className="row">
          <Link to={`/u/${board.owner.username}`} className="person">
            <Avatar person={board.owner} size={32} />
            {board.owner.display_name}
          </Link>
          <span className="quiet">{plural(board.pin_count, "pin")}</span>
          {board.is_secret && (
            <span className="quiet secret">
              <Icon name="lock" size={16} /> Only you can see this
            </span>
          )}
          {mine && (
            <>
              <button type="button" className="text-button" onClick={() => setDialog("edit")}>
                Edit
              </button>
              <button type="button" className="text-button" onClick={() => setDialog("delete")}>
                Delete
              </button>
            </>
          )}
        </div>
      </header>

      <Wall
        feed={{ kind: "board", id: board.id }}
        empty={
          <Empty title="Nothing taped here yet">
            {mine && (
              <>
                <p>Save a pin and choose {board.name}.</p>
                <Link className="button button-main" to="/">
                  Find pins
                </Link>
              </>
            )}
          </Empty>
        }
      />

      {dialog === "edit" && (
        <Dialog title="Edit board" onClose={() => setDialog(null)}>
          <BoardForm
            initial={board}
            submitLabel="Save changes"
            onSubmit={async (input) => {
              await api.updateBoard(board.id, input);
              setData({ ...board, ...input });
              setDialog(null);
              notify("Board updated");
              refreshSaves().catch(() => {});
            }}
          />
        </Dialog>
      )}
      {dialog === "delete" && (
        <Dialog title={`Delete ${board.name}?`} onClose={() => setDialog(null)}>
          <p>The pins themselves stay on Washi. Only this board goes, and it can't be undone.</p>
          <div className="row">
            <button type="button" className="button" onClick={() => setDialog(null)}>
              Keep it
            </button>
            <button
              type="button"
              className="button button-danger"
              onClick={async () => {
                try {
                  await api.deleteBoard(board.id);
                  refreshFeeds();
                  refreshSaves().catch(() => {});
                  notify("Board deleted");
                  navigate(`/u/${board.owner.username}`, { replace: true });
                } catch (error) {
                  notify(api.explain(error, "The board wasn't deleted. Try again."));
                }
              }}
            >
              Delete board
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
