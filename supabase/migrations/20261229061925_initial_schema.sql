-- Washi: core schema
-- Tables hold the data, RLS decides who sees what, triggers keep counters and notifications honest.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(display_name) between 1 and 50),
  bio text not null default '' check (char_length(bio) <= 240),
  avatar_path text,
  follower_count int not null default 0,
  following_count int not null default 0,
  created_at timestamptz not null default now()
);

create table public.topics (
  slug text primary key,
  name text not null unique,
  position int not null default 0
);

create table public.pins (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 800),
  alt_text text not null default '' check (char_length(alt_text) <= 300),
  link_url text check (link_url ~* '^https?://' and char_length(link_url) <= 2000),
  topic_slug text references public.topics (slug) on update cascade on delete set null,
  media_type text not null check (media_type in ('image', 'video')),
  media_path text not null unique,
  poster_path text,
  width int not null check (width between 1 and 20000),
  height int not null check (height between 1 and 20000),
  duration_seconds numeric(8, 2) check (duration_seconds >= 0),
  color text not null default '#d9dee8' check (color ~ '^#[0-9a-f]{6}$'),
  save_count int not null default 0,
  like_count int not null default 0,
  comment_count int not null default 0,
  created_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('english'::regconfig, title), 'A') ||
    setweight(to_tsvector('english'::regconfig, coalesce(topic_slug, '')), 'B') ||
    setweight(to_tsvector('english'::regconfig, description || ' ' || alt_text), 'C')
  ) stored,
  check (media_type = 'image' or poster_path is not null)
);

create table public.boards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  tape text not null default 'indigo'
    check (tape in ('indigo', 'persimmon', 'matcha', 'yuzu', 'plum', 'sky')),
  is_secret boolean not null default false,
  pin_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index boards_owner_name_key on public.boards (owner_id, lower(name));

create table public.board_pins (
  board_id uuid not null references public.boards (id) on delete cascade,
  pin_id uuid not null references public.pins (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (board_id, pin_id)
);

create table public.likes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  pin_id uuid not null references public.pins (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, pin_id)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  pin_id uuid not null references public.pins (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);

create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  followee_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);

create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('save', 'like', 'comment', 'follow')),
  pin_id uuid references public.pins (id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  pin_id uuid not null references public.pins (id) on delete cascade,
  reason text not null check (reason in ('spam', 'harmful', 'stolen', 'other')),
  created_at timestamptz not null default now(),
  unique (reporter_id, pin_id)
);

-- ---------------------------------------------------------------- indexes

create index pins_created_idx on public.pins (created_at desc, id desc);
create index pins_author_idx on public.pins (author_id, created_at desc);
create index pins_topic_idx on public.pins (topic_slug, created_at desc);
create index pins_search_idx on public.pins using gin (search);
create index board_pins_pin_idx on public.board_pins (pin_id);
create index board_pins_board_idx on public.board_pins (board_id, created_at desc);
create index likes_pin_idx on public.likes (pin_id);
create index comments_pin_idx on public.comments (pin_id, created_at);
create index comments_author_idx on public.comments (author_id);
create index follows_followee_idx on public.follows (followee_id);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_actor_idx on public.notifications (actor_id);
create index notifications_pin_idx on public.notifications (pin_id);
create index reports_pin_idx on public.reports (pin_id);

-- ---------------------------------------------------------------- triggers

-- A profile for every new account. Falls back to a suffixed name if the wanted one is taken.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  base text := left(regexp_replace(lower(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1), '')), '[^a-z0-9_]', '', 'g'), 20);
  candidate text;
begin
  if char_length(base) < 3 then base := 'maker' || base; end if;
  candidate := base;
  while exists (select 1 from public.profiles where username = candidate) loop
    candidate := left(base, 14) || '_' || substr(md5(random()::text), 1, 5);
  end loop;
  insert into public.profiles (id, username, display_name)
  values (new.id, candidate, left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), candidate), 50));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.on_board_pin() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  saver uuid;
  author uuid;
begin
  if tg_op = 'INSERT' then
    update public.boards set pin_count = pin_count + 1, updated_at = now() where id = new.board_id returning owner_id into saver;
    update public.pins set save_count = save_count + 1 where id = new.pin_id returning author_id into author;
    if saver <> author then
      insert into public.notifications (user_id, actor_id, kind, pin_id) values (author, saver, 'save', new.pin_id);
    end if;
  else
    update public.boards set pin_count = greatest(pin_count - 1, 0) where id = old.board_id;
    update public.pins set save_count = greatest(save_count - 1, 0) where id = old.pin_id;
  end if;
  return null;
end $$;
create trigger board_pins_changed after insert or delete on public.board_pins
  for each row execute function private.on_board_pin();

create function private.on_like() returns trigger
language plpgsql security definer set search_path = '' as $$
declare author uuid;
begin
  if tg_op = 'INSERT' then
    update public.pins set like_count = like_count + 1 where id = new.pin_id returning author_id into author;
    if author <> new.user_id then
      insert into public.notifications (user_id, actor_id, kind, pin_id) values (author, new.user_id, 'like', new.pin_id);
    end if;
  else
    update public.pins set like_count = greatest(like_count - 1, 0) where id = old.pin_id;
    delete from public.notifications where kind = 'like' and actor_id = old.user_id and pin_id = old.pin_id;
  end if;
  return null;
end $$;
create trigger likes_changed after insert or delete on public.likes
  for each row execute function private.on_like();

create function private.on_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare author uuid;
begin
  if tg_op = 'INSERT' then
    update public.pins set comment_count = comment_count + 1 where id = new.pin_id returning author_id into author;
    if author <> new.author_id then
      insert into public.notifications (user_id, actor_id, kind, pin_id) values (author, new.author_id, 'comment', new.pin_id);
    end if;
  else
    update public.pins set comment_count = greatest(comment_count - 1, 0) where id = old.pin_id;
  end if;
  return null;
end $$;
create trigger comments_changed after insert or delete on public.comments
  for each row execute function private.on_comment();

create function private.on_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.profiles set following_count = following_count + 1 where id = new.follower_id;
    update public.profiles set follower_count = follower_count + 1 where id = new.followee_id;
    insert into public.notifications (user_id, actor_id, kind) values (new.followee_id, new.follower_id, 'follow');
  else
    update public.profiles set following_count = greatest(following_count - 1, 0) where id = old.follower_id;
    update public.profiles set follower_count = greatest(follower_count - 1, 0) where id = old.followee_id;
    delete from public.notifications where kind = 'follow' and actor_id = old.follower_id and user_id = old.followee_id;
  end if;
  return null;
end $$;
create trigger follows_changed after insert or delete on public.follows
  for each row execute function private.on_follow();

-- ---------------------------------------------------------------- row level security

alter table public.profiles enable row level security;
alter table public.topics enable row level security;
alter table public.pins enable row level security;
alter table public.boards enable row level security;
alter table public.board_pins enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;
alter table public.follows enable row level security;
alter table public.notifications enable row level security;
alter table public.reports enable row level security;

create policy "profiles are public" on public.profiles for select using (true);
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "topics are public" on public.topics for select using (true);

create policy "pins are public" on public.pins for select using (true);
create policy "post own pins" on public.pins for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and split_part(media_path, '/', 1) = (select auth.uid())::text
    and (poster_path is null or split_part(poster_path, '/', 1) = (select auth.uid())::text)
  );
create policy "edit own pins" on public.pins for update to authenticated
  using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy "delete own pins" on public.pins for delete to authenticated
  using (author_id = (select auth.uid()));

create policy "see public boards and own secret boards" on public.boards for select
  using (not is_secret or owner_id = (select auth.uid()));
create policy "create own boards" on public.boards for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "edit own boards" on public.boards for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "delete own boards" on public.boards for delete to authenticated
  using (owner_id = (select auth.uid()));

-- The subquery runs under the boards policy, so pins on a secret board stay hidden.
create policy "see pins on visible boards" on public.board_pins for select
  using (exists (select 1 from public.boards b where b.id = board_id));
create policy "save to own boards" on public.board_pins for insert to authenticated
  with check (exists (select 1 from public.boards b where b.id = board_id and b.owner_id = (select auth.uid())));
create policy "remove from own boards" on public.board_pins for delete to authenticated
  using (exists (select 1 from public.boards b where b.id = board_id and b.owner_id = (select auth.uid())));

create policy "see own likes" on public.likes for select to authenticated using (user_id = (select auth.uid()));
create policy "like as self" on public.likes for insert to authenticated with check (user_id = (select auth.uid()));
create policy "unlike as self" on public.likes for delete to authenticated using (user_id = (select auth.uid()));

create policy "comments are public" on public.comments for select using (true);
create policy "comment as self" on public.comments for insert to authenticated with check (author_id = (select auth.uid()));
create policy "delete own comments or comments on own pins" on public.comments for delete to authenticated
  using (
    author_id = (select auth.uid())
    or exists (select 1 from public.pins p where p.id = pin_id and p.author_id = (select auth.uid()))
  );

create policy "follows are public" on public.follows for select using (true);
create policy "follow as self" on public.follows for insert to authenticated with check (follower_id = (select auth.uid()));
create policy "unfollow as self" on public.follows for delete to authenticated using (follower_id = (select auth.uid()));

create policy "see own notifications" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy "mark own notifications read" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "see own reports" on public.reports for select to authenticated using (reporter_id = (select auth.uid()));
create policy "report as self" on public.reports for insert to authenticated with check (reporter_id = (select auth.uid()));

-- ---------------------------------------------------------------- grants
-- Column-level grants keep counters, owners and media paths out of clients' hands.

revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.topics, public.pins, public.boards, public.board_pins, public.comments, public.follows to anon, authenticated;
grant select on public.likes, public.notifications, public.reports to authenticated;

grant update (username, display_name, bio, avatar_path) on public.profiles to authenticated;
grant insert (id, author_id, title, description, alt_text, link_url, topic_slug, media_type, media_path, poster_path, width, height, duration_seconds, color) on public.pins to authenticated;
grant update (title, description, alt_text, link_url, topic_slug) on public.pins to authenticated;
grant insert (owner_id, name, description, tape, is_secret) on public.boards to authenticated;
grant update (name, description, tape, is_secret) on public.boards to authenticated;
grant insert (board_id, pin_id) on public.board_pins to authenticated;
grant insert (user_id, pin_id) on public.likes to authenticated;
grant insert (pin_id, author_id, body) on public.comments to authenticated;
grant insert (follower_id, followee_id) on public.follows to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant insert (reporter_id, pin_id, reason) on public.reports to authenticated;
grant delete on public.pins, public.boards, public.board_pins, public.likes, public.comments, public.follows to authenticated;

-- ---------------------------------------------------------------- feeds
-- All run as the caller, so row level security still applies. They return rows of pins,
-- which lets the API page them and embed the author.

create function public.search_pins(q text) returns setof public.pins
language sql stable security invoker set search_path = '' as $$
  select p.* from public.pins p
  where p.search @@ websearch_to_tsquery('english', q)
     or p.title ilike '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by ts_rank(p.search, websearch_to_tsquery('english', q)) desc, p.save_count desc, p.created_at desc, p.id
$$;

create function public.following_feed() returns setof public.pins
language sql stable security invoker set search_path = '' as $$
  select p.* from public.pins p
  where p.author_id in (select f.followee_id from public.follows f where f.follower_id = (select auth.uid()))
  order by p.created_at desc, p.id
$$;

-- Pins that share a board count most, then the same topic, then the same author.
create function public.related_pins(p_pin uuid) returns setof public.pins
language sql stable security invoker set search_path = '' as $$
  with src as (select id, topic_slug, author_id from public.pins where id = p_pin),
  together as (
    select bp2.pin_id, count(*) as n
    from public.board_pins bp1 join public.board_pins bp2 on bp2.board_id = bp1.board_id
    where bp1.pin_id = p_pin and bp2.pin_id <> p_pin
    group by bp2.pin_id
  )
  select p.* from public.pins p cross join src left join together t on t.pin_id = p.id
  where p.id <> src.id
  order by coalesce(t.n, 0) * 3 + (p.topic_slug is not distinct from src.topic_slug)::int * 2 + (p.author_id = src.author_id)::int desc,
           p.save_count desc, p.created_at desc, p.id
$$;

revoke execute on all functions in schema public from public;
grant execute on function public.search_pins(text), public.related_pins(uuid) to anon, authenticated;
grant execute on function public.following_feed() to authenticated;

-- ---------------------------------------------------------------- storage

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('pins', 'pins', true, 52428800, array['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm','video/quicktime']),
  ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp']);

create policy "see own files" on storage.objects for select to authenticated
  using (bucket_id in ('pins', 'avatars') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id in ('pins', 'avatars') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "delete own files" on storage.objects for delete to authenticated
  using (bucket_id in ('pins', 'avatars') and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------- topics

insert into public.topics (slug, name, position) values
  ('home', 'Home', 1), ('food', 'Food', 2), ('plants', 'Plants', 3), ('art', 'Art', 4),
  ('craft', 'Craft', 5), ('travel', 'Travel', 6), ('architecture', 'Architecture', 7),
  ('style', 'Style', 8), ('photography', 'Photography', 9), ('motion', 'Motion', 10);
