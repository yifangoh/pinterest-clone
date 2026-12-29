import { supabase } from "./supabase";
import type { Board, BoardWithCovers, Comment, Cover, Notice, Pin, Profile, TapeName, Topic } from "./types";

const PERSON = "id,username,display_name,avatar_path";
const PROFILE = `${PERSON},bio,follower_count,following_count`;
const PIN = `id,title,description,alt_text,link_url,topic_slug,media_type,media_path,poster_path,width,height,duration_seconds,color,save_count,like_count,comment_count,created_at,author:profiles!pins_author_id_fkey(${PERSON})`;
const COVER = "id,media_type,media_path,poster_path,color";
const BOARD = "id,owner_id,name,description,tape,is_secret,pin_count,updated_at";

export const PAGE = 24;

type Result<T> = { data: T | null; error: { message: string; code?: string } | null };

export class ApiError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

async function run<T>(query: PromiseLike<Result<unknown>>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new ApiError(error.message, error.code);
  return data as T;
}

/** What to tell the person when a request fails. */
export function explain(error: unknown, fallback: string) {
  if (!navigator.onLine) return "You're offline. Reconnect and try again.";
  if (error instanceof ApiError && error.code === "23505") return "That name is already in use. Pick another.";
  return fallback;
}

/* ---------------------------------------------------------------- pins */

export type Feed =
  | { kind: "all" }
  | { kind: "following" }
  | { kind: "topic"; slug: string }
  | { kind: "search"; q: string }
  | { kind: "related"; pin: string }
  | { kind: "author"; id: string }
  | { kind: "board"; id: string };

export const feedKey = (feed: Feed) => JSON.stringify(feed);

export async function fetchFeed(feed: Feed, page: number): Promise<Pin[]> {
  const from = page * PAGE;
  const to = from + PAGE - 1;
  switch (feed.kind) {
    case "following":
      return run(supabase.rpc("following_feed").select(PIN).range(from, to));
    case "search":
      return run(supabase.rpc("search_pins", { q: feed.q }).select(PIN).range(from, to));
    case "related":
      return run(supabase.rpc("related_pins", { p_pin: feed.pin }).select(PIN).range(from, to));
    case "board": {
      const rows = await run<{ pin: Pin }[]>(
        supabase
          .from("board_pins")
          .select(`created_at,pin:pins!board_pins_pin_id_fkey(${PIN})`)
          .eq("board_id", feed.id)
          .order("created_at", { ascending: false })
          .order("pin_id")
          .range(from, to),
      );
      return rows.map((row) => row.pin);
    }
    default: {
      let query = supabase.from("pins").select(PIN);
      if (feed.kind === "topic") query = query.eq("topic_slug", feed.slug);
      if (feed.kind === "author") query = query.eq("author_id", feed.id);
      return run(query.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to));
    }
  }
}

export const fetchPin = (id: string) =>
  run<Pin | null>(supabase.from("pins").select(PIN).eq("id", id).maybeSingle());

export type NewPin = {
  id: string;
  author_id: string;
  title: string;
  description: string;
  alt_text: string;
  link_url: string | null;
  topic_slug: string | null;
  media_type: "image" | "video";
  media_path: string;
  poster_path: string | null;
  width: number;
  height: number;
  duration_seconds: number | null;
  color: string;
};

export const createPin = (pin: NewPin) => run<null>(supabase.from("pins").insert(pin));

export const updatePin = (
  id: string,
  changes: Pick<NewPin, "title" | "description" | "alt_text" | "link_url" | "topic_slug">,
) => run<null>(supabase.from("pins").update(changes).eq("id", id));

export async function deletePin(pin: Pin) {
  await run(supabase.from("pins").delete().eq("id", pin.id));
  await supabase.storage.from("pins").remove([pin.media_path, ...(pin.poster_path ? [pin.poster_path] : [])]);
}

export const reportPin = (reporter_id: string, pin_id: string, reason: string) =>
  run<null>(supabase.from("reports").insert({ reporter_id, pin_id, reason }));

export const fetchTopics = () => run<Topic[]>(supabase.from("topics").select("slug,name").order("position"));

/* ---------------------------------------------------------------- likes and comments */

export async function hasLiked(user_id: string, pin_id: string) {
  const row = await run(supabase.from("likes").select("pin_id").match({ user_id, pin_id }).maybeSingle());
  return row !== null;
}

export const setLike = (user_id: string, pin_id: string, on: boolean) =>
  on
    ? run(supabase.from("likes").insert({ user_id, pin_id }))
    : run(supabase.from("likes").delete().match({ user_id, pin_id }));

export const fetchComments = (pin: string) =>
  run<Comment[]>(
    supabase
      .from("comments")
      .select(`id,body,created_at,author:profiles!comments_author_id_fkey(${PERSON})`)
      .eq("pin_id", pin)
      .order("created_at")
      .limit(200),
  );

export const addComment = (author_id: string, pin_id: string, body: string) =>
  run<Comment>(
    supabase
      .from("comments")
      .insert({ author_id, pin_id, body })
      .select(`id,body,created_at,author:profiles!comments_author_id_fkey(${PERSON})`)
      .single(),
  );

export const deleteComment = (id: string) => run(supabase.from("comments").delete().eq("id", id));

/* ---------------------------------------------------------------- people */

export const fetchProfileById = (id: string) =>
  run<Profile | null>(supabase.from("profiles").select(PROFILE).eq("id", id).maybeSingle());

export const fetchProfile = (username: string) =>
  run<Profile | null>(supabase.from("profiles").select(PROFILE).eq("username", username).maybeSingle());

export const updateProfile = (
  id: string,
  changes: Partial<Pick<Profile, "username" | "display_name" | "bio" | "avatar_path">>,
) => run<Profile>(supabase.from("profiles").update(changes).eq("id", id).select(PROFILE).single());

export async function isUsernameTaken(username: string) {
  return (await fetchProfile(username)) !== null;
}

export async function isFollowing(follower_id: string, followee_id: string) {
  const row = await run(
    supabase.from("follows").select("followee_id").match({ follower_id, followee_id }).maybeSingle(),
  );
  return row !== null;
}

export const setFollow = (follower_id: string, followee_id: string, on: boolean) =>
  on
    ? run(supabase.from("follows").insert({ follower_id, followee_id }))
    : run(supabase.from("follows").delete().match({ follower_id, followee_id }));

/* ---------------------------------------------------------------- boards */

export async function fetchBoards(owner: string): Promise<BoardWithCovers[]> {
  const rows = await run<(Board & { board_pins: { pin: Cover }[] })[]>(
    supabase
      .from("boards")
      .select(`${BOARD},board_pins(created_at,pin:pins!board_pins_pin_id_fkey(${COVER}))`)
      .eq("owner_id", owner)
      .order("updated_at", { ascending: false })
      .order("created_at", { referencedTable: "board_pins", ascending: false })
      .limit(3, { referencedTable: "board_pins" }),
  );
  return rows.map(({ board_pins, ...board }) => ({ ...board, covers: board_pins.map((bp) => bp.pin) }));
}

export type BoardPage = Board & { owner: { id: string; username: string; display_name: string; avatar_path: string | null } };

export const fetchBoard = (id: string) =>
  run<BoardPage | null>(
    supabase
      .from("boards")
      .select(`${BOARD},owner:profiles!boards_owner_id_fkey(${PERSON})`)
      .eq("id", id)
      .maybeSingle(),
  );

export type BoardInput = { name: string; description: string; tape: TapeName; is_secret: boolean };

export const createBoard = (owner_id: string, input: BoardInput) =>
  run<Board>(
    supabase
      .from("boards")
      .insert({ owner_id, ...input })
      .select(BOARD)
      .single(),
  );

export const updateBoard = (id: string, input: BoardInput) =>
  run<null>(supabase.from("boards").update(input).eq("id", id));

export const deleteBoard = (id: string) => run<null>(supabase.from("boards").delete().eq("id", id));

export const savePin = (board_id: string, pin_id: string) =>
  run<null>(supabase.from("board_pins").insert({ board_id, pin_id }));

export const unsavePin = (board_id: string, pin_id: string) =>
  run<null>(supabase.from("board_pins").delete().match({ board_id, pin_id }));

/** Every board of mine, plus which pins are on them. */
export async function fetchMySaves(owner: string) {
  const boards = await run<Board[]>(
    supabase.from("boards").select(BOARD).eq("owner_id", owner).order("updated_at", { ascending: false }),
  );
  const saves: { board_id: string; pin_id: string }[] = [];
  const step = 1000;
  for (let from = 0; boards.length > 0; from += step) {
    const rows = await run<{ board_id: string; pin_id: string }[]>(
      supabase
        .from("board_pins")
        .select("board_id,pin_id,boards!inner(owner_id)")
        .eq("boards.owner_id", owner)
        .order("board_id")
        .order("pin_id")
        .range(from, from + step - 1),
    );
    saves.push(...rows);
    if (rows.length < step) break;
  }
  return { boards, saves };
}

/* ---------------------------------------------------------------- notifications */

export const fetchNotices = () =>
  run<Notice[]>(
    supabase
      .from("notifications")
      .select(
        `id,kind,read_at,created_at,actor:profiles!notifications_actor_id_fkey(${PERSON}),pin:pins!notifications_pin_id_fkey(title,${COVER})`,
      )
      .order("created_at", { ascending: false })
      .limit(60),
  );

export async function countUnread() {
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  return count ?? 0;
}

export const markAllRead = () =>
  run<null>(supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null));
