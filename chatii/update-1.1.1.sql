-- For a Chatii server set up with Winii 1.1.0. Run it once in the SQL editor. New servers only need setup.sql
begin;
alter table public.rooms add column picture text;
alter table public.members add column seen_at timestamptz, add column muted boolean not null default false;
alter table public.messages add column edited timestamptz, add column pinned timestamptz, add column game text check (char_length(game) between 1 and 120), add column reply uuid references public.messages on delete set null;
create index on public.messages (reply);
alter table private.reports add column posts jsonb;
create table private.reactions (
  message uuid not null references public.messages on delete cascade,
  person uuid not null references public.profiles on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16 and emoji !~ '[A-Za-z0-9[:space:]<>&]'),
  made timestamptz not null default clock_timestamp(), primary key (message, person, emoji)
);
create index on private.reactions (person);
-- What each person picked for themselves. No row means everything is on
create table private.choices (
  person uuid primary key references public.profiles on delete cascade,
  seen boolean not null default true, typing boolean not null default true, words text check (char_length(words) between 1 and 60)
);
-- Posts on profiles, for friends only
create table private.posts (
  id uuid primary key, author uuid not null references public.profiles on delete cascade,
  body text not null default '' check (char_length(body) <= 2000), drawing text check (char_length(drawing) <= 120000), picture text unique,
  made timestamptz not null default clock_timestamp(), check (body <> '' or drawing is not null or picture is not null)
);
create index on private.posts (author, made desc);
create table private.likes (
  post uuid not null references private.posts on delete cascade, person uuid not null references public.profiles on delete cascade,
  made timestamptz not null default now(), primary key (post, person)
);
create index on private.likes (person);
create table private.comments (
  id uuid primary key, post uuid not null references private.posts on delete cascade, person uuid not null references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 500), made timestamptz not null default clock_timestamp()
);
create index on private.comments (post, made);
create index on private.comments (person, made);
alter table private.reactions enable row level security;
alter table private.choices enable row level security;
alter table private.posts enable row level security;
alter table private.likes enable row level security;
alter table private.comments enable row level security;

-- Someone you can write to: everyone in your groups, and friends in direct chats
create function private.may_talk(r uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.in_room(r) and ((select kind from public.rooms where id = r) = 'group' or exists (select 1 from public.members where room = r and person <> (select auth.uid()) and private.friends_with(person)))
$$;
create function private.can_face(path text) returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return path ~ '^[0-9a-f-]{36}/[0-9a-f]{32}\.jpg$' and private.in_room(split_part(path, '/', 1)::uuid) and (select kind from public.rooms where id = split_part(path, '/', 1)::uuid) = 'group';
exception when others then return false;
end $$;
create function private.can_post(writer uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select writer = (select auth.uid()) or private.friends_with(writer) $$;
create function private.can_picture(path text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from private.posts where picture = path and private.can_post(author)) $$;
-- Someone who isn't a friend, but commented on a post you can see
create function private.met(p uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from private.comments c join private.posts o on o.id = c.post where c.person = p and private.can_post(o.author)) $$;
create function private.chose(p uuid, what text) returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce((select case what when 'seen' then seen else typing end from private.choices where person = p), true) $$;
create function private.invisible(p uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce((select mode = 'invisible' from private.status where person = p), false) $$;
-- A message the way one person gets it, with what it answers and its reactions
create function private.shown(m public.messages, p uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(m) || jsonb_build_object(
    'quote', (select jsonb_build_object('id', q.id, 'sender', q.sender, 'body', left(q.body, 120), 'drawing', q.drawing is not null, 'file', q.file_type, 'once', q.once, 'sent', q.sent)
      from public.messages q join public.members x on x.room = q.room and x.person = p and x.joined <= q.sent
      where q.id = m.reply and not exists (select 1 from private.blocks b where b.person = p and b.blocked = q.sender and b.made <= q.sent)),
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('person', r.person, 'emoji', r.emoji) order by r.made) from private.reactions r where r.message = m.id and not private.blocks(p, r.person)), '[]'))
$$;
drop function public.say(uuid, uuid, text, text, text, text, bigint, boolean);
drop function public.read_room(uuid);
create function public.say(mid uuid, r uuid, text_in text, drawing_in text, fname text, ftype text, fsize bigint, once_in boolean, reply_to uuid default null, game_in text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m public.messages; path text := case when fname is not null then r || '/' || mid end;
begin
  if not private.in_room(r) then raise exception 'You''re not in that chat.'; end if;
  if not private.may_talk(r) then raise exception 'You can only chat with friends.'; end if;
  select * into m from public.messages where id = mid;
  if found then if m.sender = me then return private.shown(m, me); end if; raise exception 'That didn''t work. Try again.'; end if;
  if (select count(*) from public.messages where sender = me and sent > now() - interval '10 seconds') >= 20 then raise exception 'You''re sending messages too fast.'; end if;
  if drawing_in is not null and drawing_in !~ '^[A-Za-z0-9+/]+=*$' then raise exception 'That drawing can''t be sent.'; end if;
  if path is not null and not exists (select 1 from storage.objects where bucket_id = 'drops' and name = path and owner_id = me::text) then raise exception 'The file didn''t finish uploading.'; end if;
  insert into public.messages (id, room, sender, body, drawing, file, file_name, file_type, file_size, once, game, reply)
    values (mid, r, me, coalesce(text_in, ''), drawing_in, path, fname, ftype, fsize, coalesce(once_in, false) and path is not null, game_in,
      (select q.id from public.messages q where q.id = reply_to and q.room = r and private.can_read(r, q.sent))) returning * into m;
  if path is not null then insert into public.waiting select mid, person from public.members where room = r and person <> me and not private.blocks(person, me); end if;
  update public.members set read_at = m.sent where room = r and person = me;
  perform private.tell(person, 'message', private.shown(m, person)) from public.members where room = r and not private.blocks(person, me);
  return private.shown(m, me);
end $$;

-- A chat's messages, newest first: 40 before one moment, 40 up to one moment, or the pinned ones
create function public.history(r uuid, before timestamptz default null, upto timestamptz default null, pins boolean default false) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(private.shown(q.m, auth.uid()) order by q.sent desc), '[]') from (
    select m, m.sent from public.messages m join public.members x on x.room = m.room and x.person = auth.uid() and x.joined <= m.sent
    where m.room = r and (before is null or m.sent < before) and (upto is null or m.sent <= upto) and (not pins or m.pinned is not null) and not private.hidden(m.sender, m.sent)
    order by m.sent desc limit case when pins then 50 else 40 end) q
$$;
create function public.find_messages(r uuid, words text) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'sender', q.sender, 'body', q.body, 'sent', q.sent) order by q.sent desc), '[]') from (
    select m.* from public.messages m join public.members x on x.room = m.room and x.person = auth.uid() and x.joined <= m.sent
    where m.room = r and char_length(trim(words)) between 1 and 100 and m.body ilike '%' || replace(replace(replace(trim(words), '\', '\\'), '%', '\%'), '_', '\_') || '%' and not private.hidden(m.sender, m.sent)
    order by m.sent desc limit 50) q
$$;

create function public.edit_message(mid uuid, text_in text) returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  update public.messages set body = trim(text_in), edited = clock_timestamp() where id = mid and sender = auth.uid() and game is null and private.may_talk(room) and (trim(text_in) <> '' or drawing is not null or file is not null) returning * into m;
  if m.id is null then raise exception 'That message can''t be edited.'; end if;
  perform private.tell(person, 'edited', jsonb_build_object('id', m.id, 'room', m.room, 'body', m.body, 'edited', m.edited)) from public.members where room = m.room and joined <= m.sent and not private.blocks(person, m.sender);
end $$;
-- Gone for everyone. Gives back its file if that's still on the server, for the sender to clear
create function public.delete_message(mid uuid) returns text language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  delete from public.messages where id = mid and sender = auth.uid() returning * into m;
  if m.id is null then raise exception 'That message can''t be deleted.'; end if;
  perform private.tell_room(m.room, 'unsaid', jsonb_build_object('id', m.id, 'room', m.room));
  return case when not m.file_gone then m.file end;
end $$;
create function public.react(mid uuid, emoji_in text, on_in boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m public.messages;
begin
  select * into m from public.messages where id = mid and private.can_read(room, sent) and private.may_talk(room);
  if not found then raise exception 'That message isn''t there anymore.'; end if;
  if on_in then
    perform pg_advisory_xact_lock(7203, hashtext(me::text));
    if (select count(*) from private.reactions where message = mid and person = me) >= 5 then raise exception 'That''s enough reactions for one message.'; end if;
    insert into private.reactions (message, person, emoji) values (mid, me, emoji_in) on conflict do nothing;
  else delete from private.reactions where message = mid and person = me and emoji = emoji_in; end if;
  if found then perform private.tell(person, 'react', jsonb_build_object('id', mid, 'room', m.room, 'person', me, 'emoji', emoji_in, 'on', on_in)) from public.members where room = m.room and joined <= m.sent and not private.blocks(person, me); end if;
end $$;
create function public.pin_message(mid uuid, on_in boolean) returns void language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = mid and private.can_read(room, sent) and private.may_talk(room);
  if not found then raise exception 'That message isn''t there anymore.'; end if;
  if on_in and m.once then raise exception 'View-once pictures can''t be pinned.'; end if;
  if on_in and (select count(*) from public.messages where room = m.room and pinned is not null) >= 50 then raise exception 'This chat already has 50 pinned messages.'; end if;
  update public.messages set pinned = case when on_in then clock_timestamp() end where id = mid returning * into m;
  perform private.tell(person, 'pinned', jsonb_build_object('id', mid, 'room', m.room, 'pinned', m.pinned)) from public.members where room = m.room and joined <= m.sent;
end $$;

create function public.read_room(r uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); show boolean := private.chose(me, 'seen') and not private.invisible(me); fresh boolean; t timestamptz := clock_timestamp();
begin
  select show and exists (select 1 from public.messages m where m.room = r and m.sender is distinct from me and m.sent > greatest(x.joined, coalesce(x.seen_at, '-infinity'))) into fresh from public.members x where x.room = r and x.person = me;
  update public.members set read_at = t, seen_at = case when fresh then t else seen_at end where room = r and person = me;
  if fresh then perform private.tell(person, 'seen', jsonb_build_object('room', r, 'person', me, 'at', t)) from public.members where room = r and person <> me and private.chose(person, 'seen') and not private.blocks(person, me) and not private.blocks(me, person); end if;
end $$;
create function public.typing(r uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not private.may_talk(r) or not private.chose(me, 'typing') or private.invisible(me) then return; end if;
  perform private.tell(person, 'typing', jsonb_build_object('room', r, 'person', me)) from public.members where room = r and person <> me and private.chose(person, 'typing') and not private.blocks(person, me) and not private.blocks(me, person);
end $$;
create function public.mute_room(r uuid, on_in boolean) returns void language sql security definer set search_path = '' as
$$ update public.members set muted = on_in where room = r and person = auth.uid() $$;
-- Turning Seen or typing off works both ways: you don't send it, and don't get it either
create function public.set_choices(seen_in boolean, typing_in boolean) returns void language sql security definer set search_path = '' as
$$ insert into private.choices (person, seen, typing) values (auth.uid(), seen_in, typing_in) on conflict (person) do update set seen = excluded.seen, typing = excluded.typing $$;
create function public.set_words(words_in text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p uuid;
begin
  insert into private.choices (person, words) values (me, nullif(left(trim(words_in), 60), '')) on conflict (person) do update set words = excluded.words;
  if private.showing(me) is not null then for p in select case when lo = me then hi else lo end from public.friends where me in (lo, hi) and yes loop perform private.tell(p, 'home', '{}'); end loop; end if;
end $$;
create function public.set_group_picture(r uuid, path text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.in_room(r) or (select kind from public.rooms where id = r) <> 'group' then raise exception 'You''re not in that group.'; end if;
  if path is not null and (path not like r || '/%' or not private.can_face(path)) then raise exception 'That picture can''t be used.'; end if;
  update public.rooms set picture = path where id = r; perform private.tell_room(r, 'home', '{}');
end $$;

create or replace function public.home() returns jsonb language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as id)
  select jsonb_build_object(
    'me', (select to_jsonb(p) || jsonb_build_object('words', c.words, 'seen', coalesce(c.seen, true), 'typing', coalesce(c.typing, true)) from me join public.profiles p on p.id = me.id left join private.choices c on c.person = me.id),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'name', p.name, 'picture', p.picture, 'banner', p.banner,
        'friend', case when f.yes then 'yes' when f.asked = me.id then 'asked' when f.asked is not null then 'asks' end,
        'online', s.person is not null, 'dnd', coalesce(s.mode = 'dnd', false), 'playing', s.playing, 'words', case when s.person is not null then c.words end) order by lower(p.name))
      from me, public.profiles p left join public.friends f on f.lo = least(p.id, auth.uid()) and f.hi = greatest(p.id, auth.uid())
        left join private.status s on s.person = p.id and f.yes and s.mode <> 'invisible' and s.seen > now() - interval '150 seconds'
        left join private.choices c on c.person = p.id
      where p.id <> me.id and private.knows(p.id)), '[]'),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'name', r.name, 'owner', r.owner, 'picture', r.picture, 'muted', mine.muted,
        'seen', case when private.chose(me.id, 'seen') then (select jsonb_object_agg(x.person, x.seen_at) from public.members x where x.room = r.id and x.person <> me.id and x.seen_at is not null and private.chose(x.person, 'seen') and not private.blocks(x.person, me.id)) end,
        'people', (select jsonb_agg(x.person) from public.members x where x.room = r.id),
        'last', (select jsonb_build_object('body', left(m.body, 80), 'drawing', m.drawing is not null, 'file', m.file_type, 'once', m.once, 'sender', m.sender, 'sent', m.sent) from public.messages m where m.room = r.id and m.sent >= mine.joined and not private.hidden(m.sender, m.sent) order by m.sent desc limit 1),
        'unread', (select count(*) from public.messages m where m.room = r.id and m.sent > mine.read_at and m.sender is distinct from me.id and not private.hidden(m.sender, m.sent))))
      from me join public.members mine on mine.person = me.id join public.rooms r on r.id = mine.room), '[]'),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'name', p.name) order by lower(p.name)) from me join private.blocks b on b.person = me.id join public.profiles p on p.id = b.blocked), '[]'))
$$;
create or replace function public.block_person(p uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if p = me or not (private.knows(p) or private.met(p)) then raise exception 'You can''t block that person.'; end if;
  insert into private.blocks (person, blocked) values (me, p) on conflict do nothing;
  delete from public.waiting w using public.messages m where w.message = m.id and m.sender = p and w.person = me;
  delete from public.friends where lo = least(p, me) and hi = greatest(p, me);
  if found then perform private.tell(p, 'home', '{}'); end if;
end $$;
create or replace function public.report_person(p uuid, why text, more text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if p = me or not (private.knows(p) or private.blocks(me, p) or private.met(p)) then raise exception 'You can''t report that person.'; end if;
  if why is null or why not in ('Spam or a bot', 'Harassment', 'Inappropriate content', 'Something else') or char_length(more) > 500 then raise exception 'That report couldn''t be sent.'; end if;
  perform pg_advisory_xact_lock(7202, hashtext(me::text));
  if exists (select 1 from private.reports where reporter = me and about = p and made > now() - interval '1 day') then raise exception 'You already reported them today.'; end if;
  if (select count(*) from private.reports where reporter = me and made > now() - interval '1 day') >= 5 then raise exception 'You''ve sent a lot of reports today. Try again tomorrow.'; end if;
  insert into private.reports (about, about_username, about_name, reporter, from_username, reason, note, messages, posts)
    select p, a.username, a.name, me, b.username, why, nullif(trim(more), ''), (
      select jsonb_agg(jsonb_build_object('sent', m.sent, 'text', m.body, 'file', m.file_name, 'type', m.file_type, 'drew', m.drawing is not null, 'drawing', m.pic) order by m.sent) from (
        select x.sent, x.body, x.file_name, x.file_type, x.drawing, case when x.drawing is not null and row_number() over (partition by x.drawing is not null order by x.sent desc) = 1 then x.drawing end as pic
        from public.messages x join public.members y on y.room = x.room and y.person = me and y.joined <= x.sent
        where x.sender = p and not private.hidden(x.sender, x.sent) order by x.sent desc limit 10) m), (
      select jsonb_agg(o.what) from (select * from (
        select z.made, jsonb_build_object('post', z.body, 'made', z.made, 'drawing', z.drawing, 'picture', z.picture) as what from private.posts z where z.author = p and private.can_post(p)
        union all select c.made, jsonb_build_object('comment', c.body, 'made', c.made) from private.comments c join private.posts z on z.id = c.post where c.person = p and private.can_post(z.author)) every order by made desc limit 10) o)
    from public.profiles a, public.profiles b where a.id = p and b.id = me;
end $$;

-- ---------- Posts on profiles, for the writer's friends ----------
create function public.posts(p uuid, before timestamptz default null, one uuid default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(o) || jsonb_build_object('likes', (select count(*) from private.likes l where l.post = o.id and not private.blocks(auth.uid(), l.person)), 'liked', exists (select 1 from private.likes l where l.post = o.id and l.person = auth.uid()),
    'comments', (select count(*) from private.comments c where c.post = o.id and not private.blocks(auth.uid(), c.person))) order by o.made desc), '[]')
  from (select * from private.posts where author = p and private.can_post(p) and (before is null or made < before) and (one is null or id = one) order by made desc limit 20) o
$$;
create function public.make_post(pid uuid, text_in text, drawing_in text, picture_in text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if exists (select 1 from private.posts where id = pid and author = me) then return; end if; -- sent before, when the answer got lost
  perform pg_advisory_xact_lock(7204, hashtext(me::text));
  if (select count(*) from private.posts where author = me and made > now() - interval '1 day') >= 20 then raise exception 'You can post up to 20 times a day.'; end if;
  if drawing_in is not null and drawing_in !~ '^[A-Za-z0-9+/]+=*$' then raise exception 'That drawing can''t be posted.'; end if;
  if picture_in is not null and not exists (select 1 from storage.objects where bucket_id = 'posts' and name = picture_in and name like me || '/%') then raise exception 'The picture didn''t finish uploading.'; end if;
  insert into private.posts (id, author, body, drawing, picture) values (pid, me, trim(coalesce(text_in, '')), drawing_in, picture_in);
end $$;
-- Gives back its picture, for the writer to clear
create function public.delete_post(pid uuid) returns text language sql security definer set search_path = '' as
$$ delete from private.posts where id = pid and author = auth.uid() returning picture $$;
create function public.like_post(pid uuid, on_in boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); w uuid;
begin
  select author into w from private.posts where id = pid and private.can_post(author);
  if w is null then raise exception 'That post isn''t there anymore.'; end if;
  if not on_in then delete from private.likes where post = pid and person = me; return; end if;
  insert into private.likes (post, person) values (pid, me) on conflict do nothing;
  if found and w <> me then perform private.tell(w, 'post', jsonb_build_object('why', 'like', 'id', pid, 'who', me)); end if;
end $$;
-- Everyone who can see a post can see its comments, so names come along. Pictures only of people you know
create function public.comments(pid uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'person', c.person, 'username', p.username, 'name', p.name, 'picture', case when private.knows(p.id) then p.picture end, 'body', c.body, 'made', c.made) order by c.made), '[]')
  from private.comments c join private.posts o on o.id = c.post join public.profiles p on p.id = c.person where c.post = pid and private.can_post(o.author) and not private.blocks(auth.uid(), c.person)
$$;
create function public.add_comment(cid uuid, pid uuid, text_in text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); w uuid;
begin
  select author into w from private.posts where id = pid and private.can_post(author);
  if w is null then raise exception 'That post isn''t there anymore.'; end if;
  perform pg_advisory_xact_lock(7205, hashtext(me::text));
  if (select count(*) from private.comments where person = me and made > now() - interval '1 minute') >= 10 then raise exception 'You''re commenting too fast.'; end if;
  if (select count(*) from private.comments where post = pid) >= 300 then raise exception 'This post is full of comments.'; end if;
  if trim(coalesce(text_in, '')) = '' then raise exception 'Write something first.'; end if;
  insert into private.comments (id, post, person, body) values (cid, pid, me, left(trim(text_in), 500)) on conflict do nothing;
  if found and w <> me then perform private.tell(w, 'post', jsonb_build_object('why', 'comment', 'id', pid, 'who', me, 'text', left(trim(text_in), 80))); end if;
end $$;
create function public.delete_comment(cid uuid) returns void language sql security definer set search_path = '' as
$$ delete from private.comments c using private.posts o where c.id = cid and o.id = c.post and auth.uid() in (c.person, o.author) $$;

-- Deletes the account and everything on it. Messages stay for the people who got them, without a name. Only right after typing the password
create function public.forget_me() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); near uuid[]; mine uuid[];
begin
  if me is null or coalesce((select max((a->>'timestamp')::bigint) from jsonb_array_elements(auth.jwt()->'amr') a where a->>'method' = 'password'), 0) < extract(epoch from now()) - 300 then raise exception 'Type your password again.'; end if;
  select array_agg(room) into mine from public.members where person = me;
  select array_agg(distinct x) into near from (select case when lo = me then hi else lo end as x from public.friends where me in (lo, hi) union select person from public.members where room = any(mine) and person <> me) n;
  update public.rooms r set owner = (select person from public.members where room = r.id and person <> me order by joined limit 1) where r.owner = me;
  delete from auth.users where id = me;
  delete from public.rooms r where r.id = any(mine) and not exists (select 1 from public.members where room = r.id);
  perform private.tell(x, 'home', '{}') from unnest(near) x;
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.in_room, private.friends_with, private.knows, private.can_read, private.hidden, private.can_fetch, private.file_done, private.can_put, private.can_face, private.can_picture to authenticated;
revoke execute on function public.home, public.here, public.edit_profile, public.ask_friend, public.answer_friend, public.open_dm, public.add_people, public.make_group, public.rename_group, public.leave_group, public.say, public.read_room, public.got_file, public.old_files, public.signal, public.block_person, public.unblock_person, public.report_person, public.extras, public.set_gif_key, public.history, public.find_messages, public.edit_message, public.delete_message, public.react, public.pin_message, public.typing, public.mute_room, public.set_choices, public.set_words, public.set_group_picture, public.posts, public.make_post, public.delete_post, public.like_post, public.comments, public.add_comment, public.delete_comment, public.forget_me, public.door_claim, public.door_release, public.door_join, public.door_find, public.door_recovered from public, anon, authenticated;
grant execute on function public.home, public.here, public.edit_profile, public.ask_friend, public.answer_friend, public.open_dm, public.add_people, public.make_group, public.rename_group, public.leave_group, public.say, public.read_room, public.got_file, public.old_files, public.signal, public.block_person, public.unblock_person, public.report_person, public.extras, public.set_gif_key, public.history, public.find_messages, public.edit_message, public.delete_message, public.react, public.pin_message, public.typing, public.mute_room, public.set_choices, public.set_words, public.set_group_picture, public.posts, public.make_post, public.delete_post, public.like_post, public.comments, public.add_comment, public.delete_comment, public.forget_me to authenticated;
grant execute on function public.door_claim, public.door_release, public.door_join, public.door_find, public.door_recovered to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('posts', 'posts', false, 3145728, array['image/jpeg']);
create policy "add a group's picture" on storage.objects for insert to authenticated with check (bucket_id = 'faces' and private.can_face(name));
create policy "see a group's picture" on storage.objects for select to authenticated using (bucket_id = 'faces' and private.can_face(name));
create policy "remove a group's picture" on storage.objects for delete to authenticated using (bucket_id = 'faces' and private.can_face(name));
create policy "add pictures to your posts" on storage.objects for insert to authenticated with check (bucket_id = 'posts' and name like (select auth.uid()) || '/%');
create policy "see pictures in your friends' posts" on storage.objects for select to authenticated using (bucket_id = 'posts' and (name like (select auth.uid()) || '/%' or private.can_picture(name)));
create policy "remove pictures from your posts" on storage.objects for delete to authenticated using (bucket_id = 'posts' and name like (select auth.uid()) || '/%');
commit;
