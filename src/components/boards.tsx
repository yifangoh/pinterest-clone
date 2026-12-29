import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import * as api from "../lib/api";
import { refreshFeeds, plural } from "../lib/hooks";
import { useSession, useToast } from "../lib/session";
import { TAPES, type Board, type BoardWithCovers, type TapeName } from "../lib/types";
import { Dialog, Field, Icon, Tape, Thumb } from "./ui";

export const TAPE_NAMES: Record<TapeName, string> = {
  indigo: "Indigo stripe",
  persimmon: "Persimmon dot",
  matcha: "Matcha grid",
  yuzu: "Yuzu slant",
  plum: "Plum check",
  sky: "Sky wave",
};

export function BoardForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial?: Board;
  submitLabel: string;
  onSubmit: (input: api.BoardInput) => Promise<void>;
}) {
  const { boards } = useSession();
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [tape, setTape] = useState<TapeName>(initial?.tape ?? TAPES[boards.length % TAPES.length]);
  const [secret, setSecret] = useState(initial?.is_secret ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Give the board a name.");
    setBusy(true);
    setError("");
    try {
      await onSubmit({ name: name.trim(), description: description.trim(), tape, is_secret: secret });
    } catch (problem) {
      setError(
        problem instanceof api.ApiError && problem.code === "23505"
          ? "You already have a board with that name."
          : api.explain(problem, "The board didn't save. Try again."),
      );
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <Field label="Name" error={error}>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus placeholder="Kitchen ideas" />
      </Field>
      <Field label="Description" hint="Optional">
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} rows={2} />
      </Field>
      <fieldset className="tape-picker">
        <legend>Tape</legend>
        {TAPES.map((option) => (
          <label key={option} title={TAPE_NAMES[option]}>
            <input type="radio" name="tape" checked={tape === option} onChange={() => setTape(option)} aria-label={TAPE_NAMES[option]} />
            <Tape tape={option} />
          </label>
        ))}
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} />
        <span>
          Keep it secret
          <small>Only you can see this board and what's on it.</small>
        </span>
      </label>
      <button className="button button-main" disabled={busy}>
        {busy ? "Saving" : submitLabel}
      </button>
    </form>
  );
}

/** Pick which boards a pin is on. */
export function SaveDialog() {
  const { saving: pin, openSave, boards, savesReady, boardsFor, save, unsave, refreshSaves, me } = useSession();
  const notify = useToast();
  const [adding, setAdding] = useState(false);
  if (!pin || !me) return null;

  const on = new Set(boardsFor(pin.id).map((board) => board.id));
  const close = () => {
    setAdding(false);
    openSave(null);
  };
  const showForm = adding || (savesReady && boards.length === 0);

  async function create(input: api.BoardInput) {
    const board = await api.createBoard(me!.id, input);
    await refreshSaves();
    close();
    if (await save(pin!, board)) notify(`Saved to ${board.name}`);
  }

  return (
    <Dialog title={showForm ? "New board" : "Save to a board"} onClose={close} key={showForm ? "form" : "list"}>
      {showForm ? (
        <BoardForm submitLabel="Create and save" onSubmit={create} />
      ) : (
        <>
          <ul className="board-list">
            {boards.map((board) => (
              <li key={board.id}>
                <button
                  type="button"
                  aria-pressed={on.has(board.id)}
                  onClick={async () => {
                    if (on.has(board.id)) {
                      if (await unsave(pin, board)) notify(`Removed from ${board.name}`);
                    } else if (await save(pin, board)) notify(`Saved to ${board.name}`);
                    refreshFeeds();
                  }}
                >
                  <Tape tape={board.tape} />
                  <span className="board-list-name">
                    {board.name}
                    {board.is_secret && <Icon name="lock" size={14} />}
                  </span>
                  {on.has(board.id) && <Icon name="check" />}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="button" onClick={() => setAdding(true)}>
            New board
          </button>
        </>
      )}
    </Dialog>
  );
}

export function BoardTile({ board }: { board: BoardWithCovers }) {
  return (
    <Link to={`/board/${board.id}`} className="board-tile">
      <Tape tape={board.tape} />
      <span className="board-covers">
        {[0, 1, 2].map((i) => (board.covers[i] ? <Thumb key={i} cover={board.covers[i]} /> : <span key={i} className="thumb" />))}
      </span>
      <span className="board-name">
        {board.name}
        {board.is_secret && <Icon name="lock" size={15} />}
      </span>
      <span className="quiet">{plural(board.pin_count, "pin")}</span>
    </Link>
  );
}
