-- Babbo Natale Segreto: schema applicato al progetto Supabase "secret-santa".
-- Le tabelle sono chiuse (RLS senza policy, nessun privilegio per anon):
-- il sito accede solo tramite le funzioni ss_*, che verificano i token segreti.

create extension if not exists pgcrypto with schema extensions;

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  budget text check (char_length(budget) <= 40),
  event_date date,
  message text check (char_length(message) <= 1000),
  invite_code text not null unique,
  admin_token uuid not null unique default gen_random_uuid(),
  drawn_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  email text check (char_length(email) <= 120),
  wishlist text check (char_length(wishlist) <= 2000),
  token uuid not null unique default gen_random_uuid(),
  recipient_id uuid references public.participants(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index participants_group_name_uq on public.participants (group_id, lower(name));
create index participants_group_idx on public.participants (group_id);
create index participants_recipient_idx on public.participants (recipient_id);

alter table public.groups enable row level security;
alter table public.participants enable row level security;
revoke all on public.groups, public.participants from anon, authenticated;

create or replace function public.ss_create_group(
  p_name text, p_budget text, p_event_date date, p_message text,
  p_organizer_name text, p_organizer_email text, p_organizer_wishlist text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare g public.groups; p public.participants; code text;
begin
  loop
    code := upper(substr(translate(encode(gen_random_bytes(8), 'base64'), '+/=0O1Il', ''), 1, 8));
    exit when char_length(code) = 8 and not exists (select 1 from public.groups where invite_code = code);
  end loop;
  insert into public.groups(name, budget, event_date, message, invite_code)
  values (trim(p_name), nullif(trim(p_budget), ''), p_event_date, nullif(trim(p_message), ''), code)
  returning * into g;
  insert into public.participants(group_id, name, email, wishlist)
  values (g.id, trim(p_organizer_name), nullif(trim(p_organizer_email), ''), nullif(trim(p_organizer_wishlist), ''))
  returning * into p;
  return json_build_object('invite_code', g.invite_code, 'admin_token', g.admin_token, 'token', p.token);
end $$;

create or replace function public.ss_group_by_invite(p_invite text)
returns json language sql security definer set search_path = public stable as $$
  select json_build_object('name', g.name, 'budget', g.budget, 'event_date', g.event_date,
    'message', g.message, 'drawn', g.drawn_at is not null,
    'participants', (select count(*) from public.participants where group_id = g.id))
  from public.groups g where g.invite_code = upper(trim(p_invite));
$$;

create or replace function public.ss_join(p_invite text, p_name text, p_email text, p_wishlist text)
returns json language plpgsql security definer set search_path = public as $$
declare g public.groups; p public.participants;
begin
  select * into g from public.groups where invite_code = upper(trim(p_invite));
  if not found then raise exception 'Gruppo non trovato'; end if;
  if g.drawn_at is not null then raise exception 'L''estrazione è già stata fatta: chiedi all''organizzatore'; end if;
  if (select count(*) from public.participants where group_id = g.id) >= 100 then
    raise exception 'Il gruppo è pieno'; end if;
  if exists (select 1 from public.participants where group_id = g.id and lower(name) = lower(trim(p_name))) then
    raise exception 'C''è già un partecipante con questo nome'; end if;
  insert into public.participants(group_id, name, email, wishlist)
  values (g.id, trim(p_name), nullif(trim(p_email), ''), nullif(trim(p_wishlist), ''))
  returning * into p;
  return json_build_object('token', p.token);
end $$;

create or replace function public.ss_me(p_token uuid)
returns json language sql security definer set search_path = public stable as $$
  select json_build_object(
    'name', p.name, 'email', p.email, 'wishlist', p.wishlist,
    'group', json_build_object('name', g.name, 'budget', g.budget, 'event_date', g.event_date,
      'message', g.message, 'invite_code', g.invite_code, 'drawn', g.drawn_at is not null,
      'participants', (select json_agg(x.name order by x.created_at) from public.participants x where x.group_id = g.id)),
    'recipient', case when r.id is null then null else json_build_object('name', r.name, 'wishlist', r.wishlist) end)
  from public.participants p
  join public.groups g on g.id = p.group_id
  left join public.participants r on r.id = p.recipient_id
  where p.token = p_token;
$$;

create or replace function public.ss_update_wishlist(p_token uuid, p_wishlist text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.participants set wishlist = nullif(trim(p_wishlist), '') where token = p_token;
  return found;
end $$;

create or replace function public.ss_admin(p_admin uuid)
returns json language sql security definer set search_path = public stable as $$
  select json_build_object('name', g.name, 'budget', g.budget, 'event_date', g.event_date,
    'message', g.message, 'invite_code', g.invite_code, 'drawn', g.drawn_at is not null, 'drawn_at', g.drawn_at,
    'participants', coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name, 'email', p.email,
        'has_wishlist', p.wishlist is not null, 'created_at', p.created_at) order by p.created_at)
      from public.participants p where p.group_id = g.id), '[]'::json))
  from public.groups g where g.admin_token = p_admin;
$$;

create or replace function public.ss_admin_remove(p_admin uuid, p_participant uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare g public.groups;
begin
  select * into g from public.groups where admin_token = p_admin;
  if not found then raise exception 'Accesso non valido'; end if;
  if g.drawn_at is not null then raise exception 'Annulla prima l''estrazione'; end if;
  delete from public.participants where id = p_participant and group_id = g.id;
  return found;
end $$;

-- Estrazione: mescola e chiude un unico ciclo, così nessuno pesca se stesso.
create or replace function public.ss_admin_draw(p_admin uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare g public.groups; ids uuid[]; n int;
begin
  select * into g from public.groups where admin_token = p_admin for update;
  if not found then raise exception 'Accesso non valido'; end if;
  if g.drawn_at is not null then raise exception 'Estrazione già fatta'; end if;
  select array_agg(id order by random()) into ids from public.participants where group_id = g.id;
  n := coalesce(array_length(ids, 1), 0);
  if n < 3 then raise exception 'Servono almeno 3 partecipanti'; end if;
  for i in 1..n loop
    update public.participants set recipient_id = ids[(i % n) + 1] where id = ids[i];
  end loop;
  update public.groups set drawn_at = now() where id = g.id;
  return true;
end $$;

create or replace function public.ss_admin_reset(p_admin uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare g public.groups;
begin
  select * into g from public.groups where admin_token = p_admin for update;
  if not found then raise exception 'Accesso non valido'; end if;
  update public.participants set recipient_id = null where group_id = g.id;
  update public.groups set drawn_at = null where id = g.id;
  return true;
end $$;

create or replace function public.ss_admin_update(p_admin uuid, p_name text, p_budget text, p_event_date date, p_message text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.groups set name = trim(p_name), budget = nullif(trim(p_budget), ''),
    event_date = p_event_date, message = nullif(trim(p_message), '')
  where admin_token = p_admin;
  return found;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'ss_create_group(text,text,date,text,text,text,text)', 'ss_group_by_invite(text)',
    'ss_join(text,text,text,text)', 'ss_me(uuid)', 'ss_update_wishlist(uuid,text)',
    'ss_admin(uuid)', 'ss_admin_remove(uuid,uuid)', 'ss_admin_draw(uuid)',
    'ss_admin_reset(uuid)', 'ss_admin_update(uuid,text,text,date,text)']
  loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
