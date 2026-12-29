export const TAPES = ["indigo", "persimmon", "matcha", "yuzu", "plum", "sky"] as const;
export type TapeName = (typeof TAPES)[number];

export type Person = {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
};

export type Profile = Person & {
  bio: string;
  follower_count: number;
  following_count: number;
};

export type Pin = {
  id: string;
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
  save_count: number;
  like_count: number;
  comment_count: number;
  created_at: string;
  author: Person;
};

export type Board = {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  tape: TapeName;
  is_secret: boolean;
  pin_count: number;
  updated_at: string;
};

export type Cover = Pick<Pin, "id" | "media_type" | "media_path" | "poster_path" | "color">;
export type BoardWithCovers = Board & { covers: Cover[] };

export type Comment = { id: string; body: string; created_at: string; author: Person };

export type Notice = {
  id: number;
  kind: "save" | "like" | "comment" | "follow";
  read_at: string | null;
  created_at: string;
  actor: Person;
  pin: (Cover & { title: string }) | null;
};

export type Topic = { slug: string; name: string };
