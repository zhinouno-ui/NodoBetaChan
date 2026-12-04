-- Celulares de la oficina (4/12/2026). Ver docs/CELULARES.md.
-- La PC del encargado corre "NODO Celulares" y da un enlace. Ese enlace se guarda acá, por oficina.
-- NODO operativo muestra "📱 Celulares" en el menú sólo si la oficina está prendida y tiene enlace;
-- si no, o si la consulta falla, NODO sigue exactamente como hoy (Juan, 30/11).
-- Mientras el admin no tenga la pantalla, se prende por SQL:
--   insert into public.celulares_oficinas(pc_codigo, habilitado, enlace, cambiado_por)
--   values ('P4', true, 'http://100.x.x.x:8790/?k=CLAVE', 'sql')
--   on conflict (pc_codigo) do update set habilitado = excluded.habilitado, enlace = excluded.enlace,
--     cambiado_por = excluded.cambiado_por, updated_at = now();
-- El enlace lleva la clave de la PC del encargado: nunca llega al renderer de NODO, sólo al main.

create table if not exists public.celulares_oficinas (
  pc_codigo text primary key,
  habilitado boolean not null default false,
  enlace text not null default '',
  cambiado_por text,
  updated_at timestamptz not null default now());
alter table public.celulares_oficinas enable row level security;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on public.celulares_oficinas from anon, authenticated, public';
  end if;
end $$;

-- NODO operativo (main, con el secret del panel). Mismo emparejamiento de oficina que panel_get_proxy:
-- exacto → PC↔P → _normalizar_pc, prefiriendo el exacto.
create or replace function public.panel_get_celulares(p_secret text, p_pc_codigo text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r public.celulares_oficinas; v_pc text := upper(btrim(coalesce(p_pc_codigo, '')));
begin
  if not public._panel_data_auth(p_secret) then raise exception 'no-auth'; end if;
  select * into r from public.celulares_oficinas c
   where upper(btrim(c.pc_codigo)) = v_pc
      or regexp_replace(upper(btrim(c.pc_codigo)), '^PC', 'P') = regexp_replace(v_pc, '^PC', 'P')
      or public._normalizar_pc(c.pc_codigo) = public._normalizar_pc(p_pc_codigo)
   order by (upper(btrim(c.pc_codigo)) = v_pc) desc
   limit 1;
  if r.pc_codigo is null or r.habilitado is not true or btrim(r.enlace) = '' then
    return jsonb_build_object('ok', true, 'habilitado', false);
  end if;
  return jsonb_build_object('ok', true, 'habilitado', true, 'enlace', btrim(r.enlace));
end $$;

-- Para la sección "Config de oficina" de admi-nodo, cuando se actualice (hoy no la usa nadie).
create or replace function public.admin_get_celulares(p_session_token text)
returns table(pc_codigo text, habilitado boolean, enlace text, cambiado_por text, updated_at timestamptz)
language plpgsql stable security definer set search_path to 'public' as $$
declare s record;
begin
  select * into s from public.panel_validar_admin_session(p_session_token);
  if s.ok is not true then raise exception 'Sesión inválida'; end if;
  return query
    select c.pc_codigo, c.habilitado, c.enlace, c.cambiado_por, c.updated_at
      from public.celulares_oficinas c
     where s.puede_todas is true or upper(c.pc_codigo) = upper(coalesce(s.pc_codigo, ''))
        or upper(c.pc_codigo) = any(coalesce(s.pcs, '{}'::text[]))
     order by c.pc_codigo;
end $$;

create or replace function public.admin_set_celulares(p_session_token text, p_pc_codigo text, p_habilitado boolean, p_enlace text)
returns jsonb language plpgsql volatile security definer set search_path to 'public' as $$
declare s record; v_pc text := upper(btrim(coalesce(p_pc_codigo, ''))); v_enlace text := btrim(coalesce(p_enlace, '')); v_quien text;
begin
  select * into s from public.panel_validar_admin_session(p_session_token);
  if s.ok is not true then raise exception 'Sesión inválida'; end if;
  if v_pc = '' or p_habilitado is null then raise exception 'DATOS_INVALIDOS'; end if;
  if s.puede_todas is not true and v_pc <> upper(coalesce(s.pc_codigo, '')) and not (v_pc = any(coalesce(s.pcs, '{}'::text[]))) then
    raise exception 'Sin permiso para %', v_pc;
  end if;
  if v_enlace <> '' and v_enlace !~* '^https?://[^[:space:]]+$' then raise exception 'ENLACE_INVALIDO'; end if;
  v_quien := left(coalesce(nullif(btrim(s.usuario), ''), nullif(btrim(s.nombre), ''), 'admin'), 100);
  insert into public.celulares_oficinas(pc_codigo, habilitado, enlace, cambiado_por, updated_at)
  values (v_pc, p_habilitado, v_enlace, v_quien, now())
  on conflict (pc_codigo) do update set habilitado = excluded.habilitado,
    enlace = case when excluded.enlace <> '' then excluded.enlace else public.celulares_oficinas.enlace end,
    cambiado_por = excluded.cambiado_por, updated_at = now();
  return jsonb_build_object('ok', true, 'pc_codigo', v_pc, 'habilitado', p_habilitado);
end $$;
