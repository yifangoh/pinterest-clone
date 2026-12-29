import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import * as api from "./api";
import { supabase } from "./supabase";
import type { Board, Pin, Profile } from "./types";

/* ---------------------------------------------------------------- toasts */

type Toast = { id: number; text: string; action?: { label: string; run: () => void } };
type Notify = (text: string, action?: Toast["action"]) => void;

const ToastContext = createContext<Notify>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const nextId = useRef(0);
  const notify = useCallback<Notify>((text, action) => setToast({ id: ++nextId.current, text, action }), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.action ? 6000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toast && (
          <div className="toast" key={toast.id}>
            <span>{toast.text}</span>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action!.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

/* ---------------------------------------------------------------- session */

type Session = {
  /** False until we know whether someone is signed in. */
  ready: boolean;
  me: Profile | null;
  email: string | null;
  setMe: (profile: Profile) => void;
  unread: number;
  clearUnread: () => void;
  boards: Board[];
  savesReady: boolean;
  boardsFor: (pinId: string) => Board[];
  refreshSaves: () => Promise<void>;
  save: (pin: Pin, board: Board) => Promise<boolean>;
  unsave: (pin: Pin, board: Board) => Promise<boolean>;
  lastBoard: Board | null;
  /** The pin whose "save to board" dialog is open. */
  saving: Pin | null;
  openSave: (pin: Pin | null) => void;
};

const SessionContext = createContext<Session | null>(null);

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession needs a SessionProvider");
  return session;
}

/** Runs the action if signed in, otherwise sends the visitor to sign up and back again. */
export function useGate() {
  const { me } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  return (action: (me: Profile) => void) => {
    if (me) action(me);
    else navigate(`/join?next=${encodeURIComponent(location.pathname + location.search)}`);
  };
}

const LAST_BOARD = "washi:last-board";
const readLastBoard = () => {
  try {
    return localStorage.getItem(LAST_BOARD);
  } catch {
    return null;
  }
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const notify = useToast();
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [email, setEmail] = useState<string | null>(null);
  const [me, setMe] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);
  const [unread, setUnread] = useState(0);
  const [boards, setBoards] = useState<Board[]>([]);
  const [saves, setSaves] = useState<Map<string, string[]>>(new Map());
  const [savesReady, setSavesReady] = useState(false);
  const [lastBoardId, setLastBoardId] = useState(readLastBoard);
  const [saving, openSave] = useState<Pin | null>(null);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
      setEmail(session?.user.email ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const loadSaves = useCallback(async (owner: string) => {
    const result = await api.fetchMySaves(owner);
    const map = new Map<string, string[]>();
    for (const { board_id, pin_id } of result.saves) map.set(pin_id, [...(map.get(pin_id) ?? []), board_id]);
    setBoards(result.boards);
    setSaves(map);
    setSavesReady(true);
  }, []);

  useEffect(() => {
    if (userId === undefined) return;
    if (userId === null) {
      setMe(null);
      setBoards([]);
      setSaves(new Map());
      setSavesReady(false);
      setUnread(0);
      openSave(null);
      setReady(true);
      return;
    }
    let live = true;
    setReady(false);
    api
      .fetchProfileById(userId)
      .then((profile) => live && setMe(profile))
      .catch(() => live && notify("Your profile didn't load. Check your connection and reload."))
      .finally(() => live && setReady(true));
    loadSaves(userId).catch(() => {});
    const poll = () => document.visibilityState === "visible" && api.countUnread().then((n) => live && setUnread(n), () => {});
    poll();
    const timer = setInterval(poll, 60_000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [userId, loadSaves, notify]);

  const setSaved = useCallback((pinId: string, boardId: string, on: boolean) => {
    setSaves((old) => {
      const rest = (old.get(pinId) ?? []).filter((id) => id !== boardId);
      return new Map(old).set(pinId, on ? [...rest, boardId] : rest);
    });
    setBoards((old) => old.map((b) => (b.id === boardId ? { ...b, pin_count: Math.max(0, b.pin_count + (on ? 1 : -1)) } : b)));
  }, []);

  const save = useCallback(
    async (pin: Pin, board: Board) => {
      setSaved(pin.id, board.id, true);
      setLastBoardId(board.id);
      try {
        localStorage.setItem(LAST_BOARD, board.id);
      } catch {
        /* Private browsing: the last board just isn't remembered. */
      }
      try {
        await api.savePin(board.id, pin.id);
        return true;
      } catch (error) {
        // Already on the board, which is what was asked for.
        if (error instanceof api.ApiError && error.code === "23505") return true;
        setSaved(pin.id, board.id, false);
        notify(api.explain(error, `That didn't save to ${board.name}. Try again.`));
        return false;
      }
    },
    [notify, setSaved],
  );

  const unsave = useCallback(
    async (pin: Pin, board: Board) => {
      setSaved(pin.id, board.id, false);
      try {
        await api.unsavePin(board.id, pin.id);
        return true;
      } catch (error) {
        setSaved(pin.id, board.id, true);
        notify(api.explain(error, `That's still on ${board.name}. Try removing it again.`));
        return false;
      }
    },
    [notify, setSaved],
  );

  const value = useMemo<Session>(() => {
    const byId = new Map(boards.map((board) => [board.id, board]));
    return {
      ready,
      me,
      email,
      setMe,
      unread,
      clearUnread: () => setUnread(0),
      boards,
      savesReady,
      boardsFor: (pinId) => (saves.get(pinId) ?? []).flatMap((id) => byId.get(id) ?? []),
      refreshSaves: async () => {
        if (userId) await loadSaves(userId);
      },
      save,
      unsave,
      lastBoard: (lastBoardId && byId.get(lastBoardId)) || null,
      saving,
      openSave,
    };
  }, [ready, me, email, unread, boards, savesReady, saves, userId, loadSaves, save, unsave, lastBoardId, saving]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
