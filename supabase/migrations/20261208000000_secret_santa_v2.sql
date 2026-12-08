-- v2: stato "ha scoperto", ritiro dal gruppo, eliminazione del gruppo, nomi nell'invito.

alter table public.participants add column if not exists seen_at timestamptz;

create or replace function public.ss_group_by_invite(p_invite text)
returns json language sql security definer set search_path = public stable as $$
  select json_build_object('name', g.name, 'budget', g.budget, 'event_date', g.event_date,
    'message', g.message, 'drawn', g.drawn_at is not null,
    'participants', (select count(*) from public.participants where group_id = g.id),
    'names', coalesce((select json_agg(p.name order by p.created_at) from public.participants p where p.group_id = g.id), '[]'::json))
  from public.groups g where g.invite_code = upper(trim(p_invite));
$$;

create or replace function public.ss_admin(p_admin uuid)
returns json language sql security definer set search_path = public stable as $$
  select json_build_object('name', g.name, 'budget', g.budget, 'event_date', g.event_date,
    'message', g.message, 'invite_code', g.invite_code, 'drawn', g.drawn_at is not null, 'drawn_at', g.drawn_at,
    'participants', coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name,
        'has_wishlist', p.wishlist is not null, 'seen', p.seen_at is not null, 'created_at', p.created_at) order by p.created_at)
      from public.participants p where p.group_id = g.id), '[]'::json))
  from public.groups g where g.admin_token = p_admin;
$$;

-- il partecipante ha aperto il proprio abbinamento
create or replace function public.ss_mark_seen(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.participants set seen_at = coalesce(seen_at, now())
  where token = p_token and recipient_id is not null;
  return found;
end $$;

-- il partecipante si ritira (solo prima dell'estrazione)
create or replace function public.ss_leave(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare p public.participants; g public.groups;
begin
  select * into p from public.participants where token = p_token;
  if not found then return false; end if;
  select * into g from public.groups where id = p.group_id;
  if g.drawn_at is not null then raise exception 'L''estrazione è già stata fatta: chiedi all''organizzatore'; end if;
  delete from public.participants where id = p.id;
  return true;
end $$;

create or replace function public.ss_admin_reset(p_admin uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare g public.groups;
begin
  select * into g from public.groups where admin_token = p_admin for update;
  if not found then raise exception 'Accesso non valido'; end if;
  update public.participants set recipient_id = null, seen_at = null where group_id = g.id;
  update public.groups set drawn_at = null where id = g.id;
  return true;
end $$;

-- elimina il gruppo con tutti i partecipanti
create or replace function public.ss_admin_delete(p_admin uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  delete from public.groups where admin_token = p_admin;
  return found;
end $$;

do $$
declare f text;
begin
  foreach f in array array['ss_mark_seen(uuid)', 'ss_leave(uuid)', 'ss_admin_delete(uuid)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
