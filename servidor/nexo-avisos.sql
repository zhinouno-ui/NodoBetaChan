-- Avisos fijos al jugador y "qué ve el jugador" (Juan, 26/12/2026: "no podemos vivir pidiendo que envíen una captura").
--
-- Todo es NUEVO salvo nexo_estado_v1 (de NEXO, sin publicar), que ahora también dice si la oficina tiene avisos.
-- Tablas sin permisos para nadie: el panel entra con su clave; el jugador, con su usuario y el teléfono vinculado.
-- Se prende por oficina en nexo_oficinas.avisos. Vuelta atrás: nexo-avisos-vuelta-atras.sql.

alter table public.nexo_oficinas add column if not exists avisos boolean not null default false;
update public.nexo_oficinas set avisos = true where pc_codigo = 'P1';

create table if not exists public.jugador_avisos (
  id bigint generated always as identity primary key, creado timestamptz not null default now(),
  pc_codigo text not null, usuario_key text not null, tipo text not null, texto text not null, operador text not null,
  vence timestamptz not null, visto timestamptz, cerrado timestamptz, cerrado_por text);
create index if not exists jugador_avisos_de on public.jugador_avisos (pc_codigo, usuario_key, creado desc);

-- Una fila por jugador: lo último que tuvo en la pantalla. Se pisa; no es un historial.
create table if not exists public.jugador_pantalla (
  pc_codigo text not null, usuario_key text not null, dato jsonb not null default '{}'::jsonb,
  cuando timestamptz not null default now(), primary key (pc_codigo, usuario_key));

alter table public.jugador_avisos enable row level security;
alter table public.jugador_pantalla enable row level security;
revoke all on public.jugador_avisos, public.jugador_pantalla from public, anon, authenticated;

-- Trae también el mínimo de retiro de la oficina, para decírselo al jugador cuando no le alcanzan las fichas (P10, P10B y
-- P10C usan $2.000). Vacío = el de siempre, $5.000, el mismo que trae el Portal.
create or replace function public.nexo_estado_v1(p_secret text, p_pc_codigo text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := upper(btrim(coalesce(p_pc_codigo, '')));
begin
  if not public._panel_data_auth(p_secret) then raise exception 'no-auth'; end if;
  return jsonb_build_object('ok', true, 'nexo', false, 'espera', false, 'avisos', false,
      'min_retiro', (select max(min_retiro) from public.landing_rutas_publicas where upper(pc_codigo) = v_pc and coalesce(activo, true)))
    || coalesce((select jsonb_build_object('nexo', nexo, 'espera', espera, 'avisos', avisos) from public.nexo_oficinas where pc_codigo = v_pc), '{}'::jsonb);
end $f$;

create or replace function public._nexo_avisos_json(p_pc text, p_key text, p_panel boolean) returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'texto', a.texto, 'creado', a.creado, 'visto', a.visto,
           'cerrado', a.cerrado, 'abierto', a.cerrado is null and a.vence > now(),
           'operador', case when p_panel then a.operador end, 'cerrado_por', case when p_panel then a.cerrado_por end)) order by a.id desc), '[]'::jsonb)
    from (select * from public.jugador_avisos where pc_codigo = p_pc and usuario_key = p_key and creado > now() - interval '7 days' order by id desc limit 15) a;
$f$;

-- El operador manda un aviso. Uno abierto por tipo (el nuevo reemplaza al anterior) y hasta tres a la vez.
-- "Cambió la cuenta" no existe más (Juan, 26/12): usan dos cuentas que se turnan y obligaba a todos a tocar un cartel.
create or replace function public.nexo_aviso_mandar_v1(p_secret text, p_pc_codigo text, p_operador text, p_usuario text, p_tipo text, p_texto text) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_key text := lower(btrim(coalesce(p_usuario, ''))); v_tipo text := upper(btrim(coalesce(p_tipo, '')));
  v_txt text := left(btrim(regexp_replace(coalesce(p_texto, ''), '[<>⟦⟧]', '', 'g')), 280); v_op text := left(btrim(coalesce(p_operador, '')), 80);
begin
  if not exists (select 1 from public.nexo_oficinas where pc_codigo = v_pc and avisos) then return jsonb_build_object('ok', false, 'motivo', 'APAGADO'); end if;
  if v_op = '' then return jsonb_build_object('ok', false, 'motivo', 'SIN_OPERADOR'); end if;
  if v_tipo not in ('COMPROBANTE', 'TITULAR', 'NO_LLEGO', 'CLAVE', 'RETIRO', 'TEXTO') or length(v_txt) < 3 then return jsonb_build_object('ok', false, 'motivo', 'DATOS'); end if;
  if not exists (select 1 from public.usuarios_portal_vinculos where pc_codigo = v_pc and lower(trim(both from usuario)) = v_key) then
    return jsonb_build_object('ok', false, 'motivo', 'NO_ESTA'); end if;
  perform pg_advisory_xact_lock(hashtextextended('jugador_avisos|' || v_pc || '|' || v_key, 0));
  update public.jugador_avisos set cerrado = now(), cerrado_por = 'REEMPLAZADO' where pc_codigo = v_pc and usuario_key = v_key and tipo = v_tipo and cerrado is null;
  if (select count(*) from public.jugador_avisos where pc_codigo = v_pc and usuario_key = v_key and cerrado is null and vence > now()) >= 3 then
    return jsonb_build_object('ok', false, 'motivo', 'YA_TRES'); end if;
  insert into public.jugador_avisos (pc_codigo, usuario_key, tipo, texto, operador, vence) values (v_pc, v_key, v_tipo, v_txt, v_op, now() + interval '48 hours');
  return jsonb_build_object('ok', true, 'avisos', public._nexo_avisos_json(v_pc, v_key, true));
end $f$;

create or replace function public.nexo_aviso_quitar_v1(p_secret text, p_pc_codigo text, p_operador text, p_id bigint) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_key text;
begin
  update public.jugador_avisos set cerrado = coalesce(cerrado, now()), cerrado_por = coalesce(cerrado_por, left(btrim(coalesce(p_operador, '')), 80))
   where id = p_id and pc_codigo = v_pc returning usuario_key into v_key;
  if v_key is null then return jsonb_build_object('ok', false, 'motivo', 'NO_ESTA'); end if;
  return jsonb_build_object('ok', true, 'avisos', public._nexo_avisos_json(v_pc, v_key, true));
end $f$;

-- Lo que se sabe del jugador aunque su Portal no lo cuente: si está validado, qué tiene sin resolver y lo último que hizo
-- él (pedidos, mensajes, enlaces con los que entró). De acá sale el renglón de NODO y qué avisos se le ofrecen (Juan, 29/12:
-- "este aviso de todavía no entró no está enganchado a nada": sólo miraba jugador_pantalla, vacía hasta publicar el Portal).
create or replace function public._nexo_jugador_hechos(p_pc text, p_key text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_u text; v_r jsonb;
begin
  select usuario into v_u from public.usuarios_portal_vinculos
   where lower(trim(both from usuario)) = p_key and pc_codigo = p_pc and coalesce(estado_vinculo, '') <> 'BLOQUEADO' limit 1;
  with s as (
    select upper(tipo) tipo, monto, upper(coalesce(estado, 'PENDIENTE')) estado, created_at from public.landing_solicitudes
     where upper(coalesce(pc_codigo, '')) = p_pc and lower(btrim(usuario)) = p_key order by created_at desc limit 15),
  c as (
    select chat_id from public.chat_sesiones where usuario in (p_key, coalesce(v_u, p_key)) and upper(coalesce(pc_codigo, '')) = p_pc
     order by ultimo_mensaje desc nulls last limit 3),
  h as (
    select tipo que, monto, estado, created_at cuando from s
    union all select 'MENSAJE', null, null, (select max(m.created_at) from public.chat_mensajes m where m.chat_id = c.chat_id and m.tipo_emisor = 'USUARIO') from c
    union all (select 'ENLACE', null, null, usado_at from public.portal_acceso_links
                where pc_codigo = p_pc and usuario in (p_key, coalesce(v_u, p_key)) and usado_at is not null order by creado_at desc limit 3))
  select jsonb_build_object('validado', v_u is not null,
    'abiertos', coalesce((select jsonb_agg(jsonb_build_object('tipo', tipo, 'monto', monto, 'cuando', created_at) order by created_at desc) from s
       where tipo in ('CARGA', 'RETIRO') and estado not in ('ACREDITADA', 'PAGADA', 'RECHAZADA', 'CANCELADA') and created_at > now() - interval '30 days'), '[]'::jsonb),
    'caida', (select jsonb_build_object('monto', monto, 'estado', estado, 'cuando', created_at) from s
       where tipo = 'CARGA' and estado in ('RECHAZADA', 'CANCELADA') and created_at > now() - interval '24 hours' order by created_at desc limit 1),
    'ultima', (select jsonb_build_object('que', que, 'monto', monto, 'estado', estado, 'cuando', cuando) from h where cuando is not null order by cuando desc limit 1)) into v_r;
  return v_r;
end $f$;

-- Lo que reemplaza a la captura: la pantalla del jugador, contada por su propio Portal, sus avisos y los hechos de arriba.
create or replace function public.nexo_jugador_ve_v1(p_secret text, p_pc_codigo text, p_usuario text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_key text := lower(btrim(coalesce(p_usuario, ''))); p record;
begin
  if not exists (select 1 from public.nexo_oficinas where pc_codigo = v_pc and avisos) then return jsonb_build_object('ok', false, 'motivo', 'APAGADO'); end if;
  select dato, cuando into p from public.jugador_pantalla where pc_codigo = v_pc and usuario_key = v_key;
  return jsonb_build_object('ok', true, 'pantalla', p.dato, 'hace', case when p.cuando is not null then extract(epoch from now() - p.cuando)::int end,
    'avisos', public._nexo_avisos_json(v_pc, v_key, true), 'hechos', public._nexo_jugador_hechos(v_pc, v_key));
end $f$;

-- La llama el Portal: cuenta qué se está viendo, marca vistos, cierra el que el jugador resolvió y trae los avisos.
create or replace function public.landing_avisos_v1(p_public_code text, p_usuario text, p_telefono text, p_ve jsonb default null, p_vistos bigint[] default null, p_hecho bigint default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_pc text; v_on boolean; v_key text := lower(btrim(coalesce(p_usuario, ''))); v_tel text := public._identidad_tel(p_telefono); v_ve jsonb;
begin
  select upper(r.pc_codigo), coalesce(o.avisos, false) into v_pc, v_on from public.landing_rutas_publicas r
    left join public.nexo_oficinas o on o.pc_codigo = upper(r.pc_codigo) where r.public_code = btrim(coalesce(p_public_code, '')) limit 1;
  if v_pc is null then return jsonb_build_object('ok', false); end if;
  if not v_on then return jsonb_build_object('ok', true, 'activa', false); end if;
  if v_key = '' or length(coalesce(v_tel, '')) < 6 or not exists (select 1 from public.usuarios_portal_vinculos
      where pc_codigo = v_pc and telefono_canon = v_tel and public._wtk_usuario_limpio(usuario) = public._wtk_usuario_limpio(v_key) and coalesce(estado_vinculo, '') <> 'BLOQUEADO') then
    return jsonb_build_object('ok', false); end if;
  -- Lo que pedía el aviso ya pasó (le acreditaron la carga, terminó el retiro) y no le queda otro abierto: se cierra
  -- solo. Nadie tiene que tocar un cartel de algo resuelto.
  update public.jugador_avisos a set cerrado = now(), cerrado_por = 'RESUELTO'
   where a.pc_codigo = v_pc and a.usuario_key = v_key and a.cerrado is null and a.tipo in ('COMPROBANTE', 'TITULAR', 'NO_LLEGO', 'RETIRO')
     and (select coalesce(bool_or(s.updated_at > a.creado and s.estado = any (case when a.tipo = 'RETIRO' then array['PAGADA', 'RECHAZADA', 'CANCELADA'] else array['ACREDITADA'] end)), false)
             and not coalesce(bool_or(s.estado not in ('ACREDITADA', 'PAGADA', 'RECHAZADA', 'CANCELADA')), false)
            from public.landing_solicitudes s
           where upper(coalesce(s.pc_codigo, '')) = v_pc and lower(btrim(s.usuario)) = v_key and s.created_at > a.creado - interval '2 days'
             and s.tipo = case when a.tipo = 'RETIRO' then 'RETIRO' else 'CARGA' end);
  if jsonb_typeof(p_ve) = 'object' then
    select jsonb_object_agg(k, left(p_ve->>k, 90)) into v_ve from unnest(array['pantalla','version','cuenta','titular','pedido','tipo','monto','desde','cartel','equipo']) k where nullif(p_ve->>k, '') is not null;
    insert into public.jugador_pantalla as j (pc_codigo, usuario_key, dato, cuando) values (v_pc, v_key, coalesce(v_ve, '{}'::jsonb), now())
      on conflict (pc_codigo, usuario_key) do update set dato = excluded.dato, cuando = now()
      where j.dato is distinct from excluded.dato or j.cuando < now() - interval '20 seconds';
  end if;
  if cardinality(p_vistos) between 1 and 15 then
    update public.jugador_avisos set visto = now() where id = any(p_vistos) and pc_codigo = v_pc and usuario_key = v_key and visto is null; end if;
  if p_hecho is not null then
    update public.jugador_avisos set cerrado = now(), cerrado_por = 'JUGADOR', visto = coalesce(visto, now()) where id = p_hecho and pc_codigo = v_pc and usuario_key = v_key and cerrado is null; end if;
  return jsonb_build_object('ok', true, 'activa', true, 'avisos', public._nexo_avisos_json(v_pc, v_key, false));
end $f$;

do $$ declare r record; begin
  for r in select p.oid::regprocedure f, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('_nexo_avisos_json', '_nexo_jugador_hechos', 'nexo_estado_v1', 'nexo_aviso_mandar_v1', 'nexo_aviso_quitar_v1', 'nexo_jugador_ve_v1', 'landing_avisos_v1') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    if r.proname !~ '^_' then execute format('grant execute on function %s to anon, authenticated', r.f); end if;
  end loop;
end $$;
