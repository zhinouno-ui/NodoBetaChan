-- NEXO, el apartado de revisión de NODO (Juan, 23/12/2026: "arma todo y lo reviso").
--
-- Todo lo de acá es NUEVO: no cambia ninguna función, tabla ni disparador que las oficinas ya usan.
-- Lo que se usa de antes: cobro_usos / cobro_decisiones (cobro-cruce.sql), reconexion_contactos, reconexion_reservas, rescate_candidatos y usuarios_portal_vinculos.
-- Tablas sin permisos para nadie: se entra sólo por las funciones, que piden la clave del panel.
-- Se prende por oficina en nexo_oficinas (nexo = la ventana y las preguntas del cartel; espera = "No la veo" le pregunta al jugador).
-- Vuelta atrás: nexo-apartado-vuelta-atras.sql.
--
-- 26/12: las cargas y los retiros los maneja cada PC en un archivo por mes (main/nexo-archivo.js); al servidor se le
-- pide sólo lo nuevo (nexo_operaciones_v1) y lo que comparten los turnos. Las de antes (nexo_cola_v1, nexo_historial_v1,
-- nexo_dia_v1, nexo_tanda_armar_v1, _nexo_fila, _nexo_refrescar) siguen en el servidor hasta que P4 pase a la versión
-- nueva: ahí se sacan. nexo_estado_v1 tiene su versión de hoy en nexo-avisos.sql: correr ese archivo después de este.

create table if not exists public.nexo_oficinas (
  pc_codigo text primary key, nexo boolean not null default false, espera boolean not null default false,
  cambiado timestamptz not null default now());
-- Los días en que las cargas están completas en lo importado del agente y no en NODO (de antes de que la oficina lo usara).
alter table public.nexo_oficinas add column if not exists agente_dias date[];

-- Todo lo que hace un operador, una fila por toque. Nunca se borra: lo deshecho queda marcado.
create table if not exists public.nexo_actividad (
  id bigint generated always as identity primary key, creado timestamptz not null default now(),
  pc_codigo text not null, operador text not null, accion text not null, usuario_key text, dato jsonb not null default '{}'::jsonb,
  antes jsonb, deshecho timestamptz);
create index if not exists nexo_actividad_pc on public.nexo_actividad (pc_codigo, creado desc);
create index if not exists nexo_actividad_usuario on public.nexo_actividad (usuario_key, creado desc);

create table if not exists public.nexo_jugadores (
  pc_codigo text not null, usuario_key text not null, mensajes int not null default 0, ultimo_mensaje timestamptz,
  vuelve timestamptz, ultimo_operador text, estado text, tel_sin_wsp text, celular text, primary key (pc_codigo, usuario_key));

-- Validación de la cuenta de cobro: dos veces. El nombre es el que se vio en la billetera.
create table if not exists public.nexo_cuentas (
  cuenta text primary key, pc_codigo text not null, usuario_key text not null, titular text, estado text not null,
  nombre1 text, por1 text, en1 timestamptz, via1 text, solicitud1 bigint,
  nombre2 text, por2 text, en2 timestamptz, via2 text, solicitud2 bigint, cambiado timestamptz not null default now());

-- "Puede figurar como": borrar lo pide uno y lo confirma otro; lo borrado queda oculto.
create table if not exists public.nexo_nombres (
  id bigint generated always as identity primary key, pc_codigo text not null, usuario_key text not null, nombre text not null,
  clave text not null, alta_por text not null, alta_en timestamptz not null default now(), monto numeric, billetera text, movimiento timestamptz,
  veces int not null default 1, borrar_por text, borrar_en timestamptz, borrar_motivo text, borrado_por text, borrado_en timestamptz);
create unique index if not exists nexo_nombres_uno on public.nexo_nombres (pc_codigo, usuario_key, clave) where borrado_en is null;

create table if not exists public.nexo_tandas (
  id bigint generated always as identity primary key, pc_codigo text not null, numero int not null, operador text not null,
  celular text not null, cuales int not null, creado timestamptz not null default now(), unique (pc_codigo, numero));
create table if not exists public.nexo_tanda_filas (
  tanda_id bigint not null references public.nexo_tandas(id) on delete cascade, telefono text not null, pc_codigo text not null,
  usuario_key text not null, usuario text not null, ultima timestamptz, wsp text, suyo boolean not null default false,
  marcado_por text, marcado_en timestamptz, borrado_en timestamptz, primary key (tanda_id, telefono));
create index if not exists nexo_tanda_filas_tel on public.nexo_tanda_filas (pc_codigo, telefono);

do $$ declare t text; begin
  foreach t in array array['nexo_oficinas','nexo_actividad','nexo_jugadores','nexo_cuentas','nexo_nombres','nexo_tandas','nexo_tanda_filas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

insert into public.nexo_oficinas (pc_codigo, nexo, espera) values ('P1', true, true), ('P4', true, false) on conflict do nothing;

-- ── piezas ────────────────────────────────────────────────────────────────────────────────────
create or replace function public._nexo_pc(p_secret text, p_pc text) returns text
language plpgsql stable security definer set search_path to 'public' as $f$
declare v text := upper(btrim(coalesce(p_pc, '')));
begin
  if not public._panel_data_auth(p_secret) then raise exception 'no-auth'; end if;
  if not exists (select 1 from public.nexo_oficinas where pc_codigo = v and nexo) then raise exception 'NEXO_APAGADO'; end if;
  return v;
end $f$;

create or replace function public._nexo_hoy(t timestamptz) returns date
language sql immutable parallel safe as $f$ select (t at time zone 'America/Argentina/Buenos_Aires')::date $f$;

-- Mismo nombre, o casi: otro orden, un segundo nombre de más o unas letras.
create or replace function public._nexo_nombre_igual(a text, b text) returns boolean
language plpgsql stable security definer set search_path to 'public', 'extensions' as $f$
declare x text[]; y text[]; cx text; cy text;
begin
  x := string_to_array(nullif(btrim(public._nodo_tit_norm(a)), ''), ' ');
  y := string_to_array(nullif(btrim(public._nodo_tit_norm(b)), ''), ' ');
  if x is null or y is null then return false; end if;
  if least(cardinality(x), cardinality(y)) >= 2 and (x <@ y or y <@ x) then return true; end if;
  select string_agg(w, ' ' order by w) into cx from unnest(x) w;
  select string_agg(w, ' ' order by w) into cy from unnest(y) w;
  return cx = cy or (length(cx) >= 8 and length(cx) < 200 and length(cy) < 200 and public.levenshtein(cx, cy) <= 3);
end $f$;

-- ── estado de la oficina (lo mira NODO al entrar) ──────────────────────────────────────────────
create or replace function public.nexo_estado_v1(p_secret text, p_pc_codigo text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._panel_data_auth(p_secret) then raise exception 'no-auth'; end if;
  return coalesce((select jsonb_build_object('ok', true, 'nexo', nexo, 'espera', espera) from public.nexo_oficinas
                    where pc_codigo = upper(btrim(coalesce(p_pc_codigo, '')))), jsonb_build_object('ok', true, 'nexo', false, 'espera', false));
end $f$;

-- ── Movimientos: NODO los guarda en la PC, un archivo por mes (main/nexo-archivo.js) ────────────
-- Acá no se calcula nada: se entrega lo que a la PC le falta. Lo nuevo (p_despues) o lo anterior (p_antes), por número.
create or replace function public._nexo_op(h public.historial_ops) returns jsonb
language sql stable as $f$
  select jsonb_build_array(h.id, floor(extract(epoch from h.created_at))::bigint, btrim(coalesce(h.usuario, '')),
    case when h.reversion_de is not null then 'DEVOLUCION' when coalesce(h.origen, '') = 'PROMO_BONO' then 'BONO' else h.tipo end,
    trim_scale(round(coalesce(h.monto, 0), 2)), btrim(coalesce(h.billetera_nombre, '')), btrim(coalesce(h.operador, '')), upper(btrim(coalesce(h.estado, '')))) $f$;

create or replace function public.nexo_operaciones_v1(p_secret text, p_pc_codigo text, p_despues bigint default null, p_antes bigint default null, p_limite int default 3000) returns jsonb
language plpgsql stable security definer set search_path to 'public' set plan_cache_mode to 'force_custom_plan' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_n int := least(greatest(coalesce(p_limite, 3000), 1), 4000); v_f jsonb; v_c int;
begin
  if p_despues is not null then
    with n as materialized (
      select h, h.id, h.reversion_de from public.historial_ops h
       where h.pc_codigo = v_pc and h.id > p_despues and h.tipo in ('CARGA', 'RETIRO') order by h.id limit v_n),
    -- Una devolución anula una carga que puede ser de antes: va junto, así la PC también corrige esa.
    a as (select o, o.id from public.historial_ops o where o.pc_codigo = v_pc and o.id in (select n.reversion_de from n where n.reversion_de <= p_despues))
    select (select count(*) from n), (select jsonb_agg(public._nexo_op(q.h) order by q.id) from (select n.h, n.id from n union all select a.o, a.id from a) q) into v_c, v_f;
  else
    with n as materialized (
      select h, h.id from public.historial_ops h
       where h.pc_codigo = v_pc and (p_antes is null or h.id < p_antes) and h.tipo in ('CARGA', 'RETIRO') order by h.id desc limit v_n)
    select (select count(*) from n), (select jsonb_agg(public._nexo_op(n.h) order by n.id desc) from n) into v_c, v_f;
  end if;
  return jsonb_build_object('ok', true, 'filas', coalesce(v_f, '[]'::jsonb), 'mas', v_c = v_n)
    || case when p_despues is null and p_antes is null then jsonb_build_object('agente', coalesce((select to_jsonb(agente_dias) from public.nexo_oficinas where pc_codigo = v_pc), '[]'::jsonb)) else '{}'::jsonb end;
end $f$;

-- Los días que NODO no tiene completos (antes de que la oficina lo usara) salen de lo que se importó del agente.
-- Van con número negativo, para no chocar con los de NODO. p_fecha y p_id: por dónde iba.
create or replace function public.nexo_importadas_v1(p_secret text, p_pc_codigo text, p_fecha timestamptz default null, p_id bigint default null, p_limite int default 3000) returns jsonb
language plpgsql stable security definer set search_path to 'public' set plan_cache_mode to 'force_custom_plan' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_n int := least(greatest(coalesce(p_limite, 3000), 1), 4000); v_d date[]; v jsonb;
begin
  select agente_dias into v_d from public.nexo_oficinas where pc_codigo = v_pc;
  if coalesce(cardinality(v_d), 0) = 0 then return jsonb_build_object('ok', true, 'filas', '[]'::jsonb); end if;
  -- La importación guardó la hora argentina como si fuera UTC (medido contra NODO en 7 oficinas: 3 horas justas). Acá sale la hora real.
  with x as materialized (
    select a.id, a.fecha, btrim(a.alias) alias, a.cantidad, a.tipo from public.agente_operaciones_importadas a
     where a.pc_codigo = v_pc and a.fecha <= least(p_fecha, (v_d[cardinality(v_d)] + 1)::timestamp at time zone 'UTC')
       and (p_fecha is null or a.fecha < p_fecha or a.id < p_id) and (a.fecha at time zone 'UTC')::date = any(v_d)
       and a.estado = 'DONE' and a.tipo in ('Deposito de un jugador', 'Retirada de un jugador') and a.cantidad <> 0 and btrim(coalesce(a.alias, '')) <> ''
     order by a.fecha desc, a.id desc limit v_n)
  select jsonb_build_object('ok', true,
    'filas', coalesce(jsonb_agg(jsonb_build_array(-id, floor(extract(epoch from fecha))::bigint + 10800, alias,
        case when cantidad < 0 or tipo = 'Retirada de un jugador' then 'RETIRO' else 'CARGA' end, trim_scale(round(abs(cantidad), 2)), '', '', 'OK') order by fecha desc, id desc), '[]'::jsonb),
    'sigue', case when count(*) = v_n then (select jsonb_build_object('fecha', y.fecha, 'id', y.id) from x y order by y.fecha, y.id limit 1) end) into v from x;
  return v;
end $f$;

-- ── Jugadores: lo que comparten los turnos ─────────────────────────────────────────────────────
-- Cuánto y cuándo carga cada uno lo sabe la PC por su archivo. De acá salen el teléfono, los avisos prendidos y a quién ya se le escribió.
create or replace function public.nexo_gente_v1(p_secret text, p_pc_codigo text, p_usuarios text[]) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v jsonb;
begin
  if coalesce(cardinality(p_usuarios), 0) > 9000 then return jsonb_build_object('ok', false, 'motivo', 'SIN_DATOS'); end if;
  with q as materialized (select lower(btrim(coalesce(u, ''))) uk, (n - 1)::int i from unnest(p_usuarios) with ordinality x(u, n)),
  t as materialized (
    select q.i, q.uk, (select right(regexp_replace(x.telefono_canon, '\D', '', 'g'), 10) from public.usuarios_portal_vinculos x
        where lower(btrim(x.usuario)) = q.uk and x.pc_codigo = v_pc and coalesce(x.estado_vinculo, '') <> 'DUPLICADO' and x.reemplazado_por is null
          and length(regexp_replace(coalesce(x.telefono_canon, ''), '\D', '', 'g')) >= 10 order by x.id desc limit 1) tel,
      exists (select 1 from public.push_subscriptions p where lower(btrim(p.usuario)) = q.uk and coalesce(p.activa, true) = true) push from q),
  c as (
    select t.i, coalesce(k.mensajes, case when r.estado in ('CONTACTADO', 'NO_CONTESTA') then 1 end, 0) n,
        case when k.mensajes > 0 then k.ultimo_mensaje when r.estado in ('CONTACTADO', 'NO_CONTESTA') then r.ultimo_intento_at end ult,
        case when k.mensajes > 0 then k.vuelve when r.estado in ('CONTACTADO', 'NO_CONTESTA') then r.ultimo_intento_at + interval '3 days' end vuelve,
        case when k.mensajes > 0 then k.ultimo_operador else r.operador end op, k.celular,
        case when k.estado = 'NO_QUIERE' then 'NO_QUIERE' when k.estado = 'SIN_WSP' and k.tel_sin_wsp = t.tel then 'SIN_WSP' when r.estado = 'DESCARTADO' and k.estado is null then 'DESCARTADO' end fuera, r.updated_at desde
      from t left join public.nexo_jugadores k on k.pc_codigo = v_pc and k.usuario_key = t.uk left join public.reconexion_contactos r on r.pc_codigo = v_pc and r.usuario = t.uk
     where k.usuario_key is not null or r.usuario is not null)
  select jsonb_build_object('ok', true, 'tel', coalesce((select jsonb_agg(coalesce(tel, '') order by i) from t), '[]'::jsonb),
    'push', coalesce((select jsonb_agg(i order by i) from t where push), '[]'::jsonb),
    'contactos', coalesce((select jsonb_agg(jsonb_build_array(i, n, floor(extract(epoch from ult)), floor(extract(epoch from vuelve)), op, celular, fuera, floor(extract(epoch from desde)))) from c), '[]'::jsonb),
    'tomados', coalesce((select jsonb_agg(jsonb_build_array(usuario, operador)) from public.reconexion_reservas where pc_codigo = v_pc and tomado_at > now() - interval '30 minutes'), '[]'::jsonb)) into v;
  return v;
end $f$;

-- Un solo jugador, para revisar antes de anotarle algo: los mensajes cuentan si son posteriores a su última carga.
create or replace function public._nexo_uno(p_pc text, p_u text)
returns table (telefono text, ultima timestamptz, mensajes int, vuelve timestamptz, ultimo_operador text, celular text, fuera text)
language sql stable security definer set search_path to 'public' as $f$
  with u as (select
      (select max(h.created_at) from public.historial_ops h where lower(btrim(h.usuario)) = p_u and h.pc_codigo = p_pc and h.tipo = 'CARGA' and h.estado = 'OK' and h.monto > 0
          and h.reversion_de is null and coalesce(h.origen, '') <> 'PROMO_BONO') ult,
      (select right(regexp_replace(x.telefono_canon, '\D', '', 'g'), 10) from public.usuarios_portal_vinculos x where lower(btrim(x.usuario)) = p_u and x.pc_codigo = p_pc
          and coalesce(x.estado_vinculo, '') <> 'DUPLICADO' and x.reemplazado_por is null and length(regexp_replace(coalesce(x.telefono_canon, ''), '\D', '', 'g')) >= 10 order by x.id desc limit 1) tel),
  j as (select u.*, k.mensajes, k.ultimo_mensaje, k.vuelve, k.ultimo_operador, k.celular, k.estado, k.tel_sin_wsp, c.estado cestado, c.operador coperador, c.ultimo_intento_at cult, c.updated_at cambio,
      coalesce(k.ultimo_mensaje > coalesce(u.ult, '2000-01-01'), false) nuestro,
      coalesce(c.estado in ('CONTACTADO', 'NO_CONTESTA') and c.ultimo_intento_at > coalesce(u.ult, '2000-01-01'), false) suyo
    from u left join public.nexo_jugadores k on k.pc_codigo = p_pc and k.usuario_key = p_u left join public.reconexion_contactos c on c.pc_codigo = p_pc and c.usuario = p_u)
  select tel, ult, case when nuestro then mensajes when suyo then 1 else 0 end, case when nuestro then j.vuelve when suyo then cult + interval '3 days' end,
    case when nuestro then j.ultimo_operador when suyo then coperador end, j.celular,
    case when estado = 'NO_QUIERE' then 'NO_QUIERE' when estado = 'SIN_WSP' and tel_sin_wsp = tel then 'SIN_WSP' when cestado = 'DESCARTADO' and estado is null and cambio > coalesce(ult, '2000-01-01') then 'DESCARTADO' end from j
$f$;

-- Los que se registraron hace poco y los que pidieron y se les cerró o rechazó. La PC saca a los que ya cargaron.
create or replace function public.nexo_altas_v1(p_secret text, p_pc_codigo text) returns jsonb
language plpgsql stable security definer set search_path to 'public' set plan_cache_mode to 'force_custom_plan' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo);
begin
  return jsonb_build_object('ok', true,
    'altas', coalesce((select jsonb_agg(jsonb_build_array(btrim(x.usuario), right(regexp_replace(x.telefono_canon, '\D', '', 'g'), 10), floor(extract(epoch from x.created_at)))) from public.usuarios_portal_vinculos x
        where x.pc_codigo = v_pc and x.created_at > now() - interval '45 days' and coalesce(x.estado_vinculo, '') <> 'DUPLICADO' and x.reemplazado_por is null and btrim(coalesce(x.usuario, '')) <> ''), '[]'::jsonb),
    'pidieron', coalesce((select jsonb_agg(distinct lower(btrim(s.usuario))) from public.landing_solicitudes s
        where s.pc_codigo = v_pc and s.estado in ('RECHAZADA', 'CERRADO') and s.created_at > now() - interval '45 days' and btrim(coalesce(s.usuario, '')) <> ''), '[]'::jsonb));
end $f$;

-- El detalle de los que pidieron y nunca cargaron: qué pidieron, y si su teléfono es de otro usuario.
create or replace function public.nexo_pidieron_v1(p_secret text, p_pc_codigo text, p_usuarios text[]) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo);
begin
  if coalesce(cardinality(p_usuarios), 0) > 600 then return jsonb_build_object('ok', false, 'motivo', 'SIN_DATOS'); end if;
  return jsonb_build_object('ok', true, 'filas', coalesce((select jsonb_agg(jsonb_build_object('usuario', q.u, 'en', s.created_at, 'tipo', upper(s.tipo), 'monto', coalesce(s.monto, 0), 'estado', upper(s.estado),
      'telefono', t.tel, 'de', d.otros) order by s.created_at desc)
    from (select distinct lower(btrim(x)) u from unnest(p_usuarios) x where btrim(coalesce(x, '')) <> '') q
    cross join lateral (select l.* from public.landing_solicitudes l where upper(coalesce(l.pc_codigo, '')) = v_pc and lower(btrim(l.usuario)) = q.u order by l.created_at desc limit 1) s
    cross join lateral (select right(regexp_replace(coalesce(nullif(s.telefono, ''), nullif(s.metadata->>'telefono', ''),
        (select x.telefono_canon from public.usuarios_portal_vinculos x where lower(btrim(x.usuario)) = q.u and x.pc_codigo = v_pc order by x.id desc limit 1), ''), '\D', '', 'g'), 10) tel) t
    -- Los otros usuarios con ese mismo teléfono, el más parecido primero. La PC elige el que sí carga.
    left join lateral (select jsonb_agg(jsonb_build_array(o.u, public.reconexion_clase_duplicado(left(q.u, 200), left(o.u, 200)))) otros from (
        select lower(btrim(v.usuario)) u from public.usuarios_portal_vinculos v where length(t.tel) = 10 and v.telefono_canon = t.tel and v.pc_codigo = v_pc and lower(btrim(v.usuario)) <> q.u and v.reemplazado_por is null
         order by public.levenshtein(left(lower(btrim(v.usuario)), 200), left(q.u, 200)), v.id desc limit 5) o) d on true
    where not exists (select 1 from public.reconexion_contactos c where c.pc_codigo = v_pc and c.usuario = q.u and c.estado = 'DESCARTADO')), '[]'::jsonb));
end $f$;

-- Buscar a cualquiera de la oficina, haya cargado o no.
create or replace function public.nexo_buscar_v1(p_secret text, p_pc_codigo text, p_texto text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_q text := left(lower(btrim(coalesce(p_texto, ''))), 60); v_d text;
begin
  v_d := case when v_q !~ '[a-z]' then regexp_replace(v_q, '\D', '', 'g') else '' end;
  if length(v_q) < 3 then return jsonb_build_object('ok', true, 'filas', '[]'::jsonb); end if;
  return jsonb_build_object('ok', true, 'filas', coalesce((select jsonb_agg(jsonb_build_array(q.uk, q.tel, q.desde, q.estado, q.ahora)) from (
    select lower(btrim(x.usuario)) uk, right(regexp_replace(coalesce(x.telefono_canon, ''), '\D', '', 'g'), 10) tel, floor(extract(epoch from x.created_at)) desde, x.estado_vinculo estado, x.reemplazado_por ahora
      from public.usuarios_portal_vinculos x
     where x.pc_codigo = v_pc and (strpos(lower(btrim(x.usuario)), v_q) > 0 or (length(v_d) >= 4 and strpos(coalesce(x.telefono_canon, ''), right(v_d, 10)) > 0))
     order by lower(btrim(x.usuario)) <> v_q, strpos(lower(btrim(x.usuario)), v_q) <> 1, x.id desc limit 60) q), '[]'::jsonb));
end $f$;

-- Quién hizo qué en NEXO, un renglón por cosa hecha: de acá salen todos los números de Turnos y Equipo, y se pueden abrir.
create or replace function public.nexo_hecho_v1(p_secret text, p_pc_codigo text, p_desde timestamptz, p_hasta timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_h timestamptz := coalesce(p_hasta, now() + interval '1 day');
begin
  if p_desde is null or v_h - p_desde > interval '100 days' then return jsonb_build_object('ok', false, 'motivo', 'SIN_DATOS'); end if;
  return jsonb_build_object('ok', true, 'ahora', now(), 'filas', coalesce((select jsonb_agg(q.f) from (
    (select jsonb_build_array('a' || a.id, floor(extract(epoch from a.creado)), a.operador, a.accion, a.usuario_key,
        left(coalesce(nullif(a.dato->>'motivo', ''), case when a.accion = 'CUENTA' then coalesce(a.dato->>'estado', 'NO_ENCUENTRO') when a.accion like 'GRUPO%' then (select string_agg(x, ', ') from jsonb_array_elements_text(a.dato->'usuarios') x)
            when a.accion like 'NOMBRE%' then a.dato->>'nombre' when a.accion in ('NOTA', 'REPORTE') then a.dato->>'texto' when a.accion = 'TANDA' then a.dato->>'numero' when a.accion = 'TEL_BORRADOS' then a.dato->>'cantidad' end, ''), 160),
        coalesce((a.dato->>'n')::int, 0), case when a.deshecho is not null then 1 else 0 end) f
       from public.nexo_actividad a where a.pc_codigo = v_pc and a.creado >= p_desde and a.creado < v_h and a.accion <> 'REVISADO' order by a.creado desc limit 6000)
    union all
    (select jsonb_build_array('t' || t.tanda_id || ':' || t.telefono, floor(extract(epoch from t.marcado_en)), t.marcado_por, 'TELEFONO', t.usuario_key, t.wsp, 0, 0)
       from public.nexo_tanda_filas t where t.pc_codigo = v_pc and t.marcado_en >= p_desde and t.marcado_en < v_h and t.wsp is not null order by t.marcado_en desc limit 6000)) q), '[]'::jsonb));
end $f$;

-- El grupo de un usuario: todos los que se tocan por cuenta de cobro o por titular, también a través de otro.
create or replace function public._nexo_grupo(p_pc text, p_usuario text) returns text[]
language plpgsql stable security definer set search_path to 'public' as $f$
declare g text[] := array[p_usuario]; n text[]; i int;
begin
  for i in 1..4 loop
    select array_agg(distinct x) into n from (
      select unnest(g) x union
      select u.usuario_key from public.cobro_usos u
       where u.pc_codigo = p_pc and u.creado > now() - interval '90 days' and not (u.usuario_key = any(g))
         and exists (select 1 from public.cobro_usos m where m.pc_codigo = p_pc and m.creado > now() - interval '90 days' and m.usuario_key = any(g)
                       and (m.cuentas && u.cuentas or m.tit_clave = u.tit_clave)
                       and coalesce((select k.decision from public.cobro_decisiones k where k.decision in ('MISMA_PERSONA', 'OTRA_PERSONA')
                              and ((k.usuario_key = m.usuario_key and k.otro_usuario_key = u.usuario_key) or (k.usuario_key = u.usuario_key and k.otro_usuario_key = m.usuario_key))
                              order by k.creado desc limit 1), '') <> 'OTRA_PERSONA')) q;
    exit when cardinality(n) = cardinality(g) or cardinality(n) > 12;
    g := n;
  end loop;
  return g;
end $f$;

-- La ficha: lo que la PC no sabe por su archivo. Cuentas, titulares, con quién se toca y lo que anotaron todos los turnos.
create or replace function public.nexo_ficha_v1(p_secret text, p_pc_codigo text, p_usuario text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_u text := lower(btrim(coalesce(p_usuario, ''))); f record;
begin
  select * into f from public._nexo_uno(v_pc, v_u);
  return jsonb_build_object('ok', true, 'usuario', v_u, 'telefono', f.telefono, 'ultima', f.ultima,
    'push', exists (select 1 from public.push_subscriptions p where lower(btrim(p.usuario)) = v_u and coalesce(p.activa, true) = true),
    'contacto', jsonb_build_object('n', f.mensajes, 'vuelve', f.vuelve, 'operador', f.ultimo_operador, 'celular', f.celular, 'fuera', f.fuera),
    'tomado', (select operador from public.reconexion_reservas where pc_codigo = v_pc and usuario = v_u and tomado_at > now() - interval '30 minutes'),
    'vinculo', (select jsonb_build_object('estado', x.estado_vinculo, 'desde', x.created_at, 'app', x.app_instalada, 'ahora', x.reemplazado_por) from public.usuarios_portal_vinculos x
        where x.pc_codigo = v_pc and lower(btrim(x.usuario)) = v_u order by x.id desc limit 1),
    'cuentas', coalesce((select jsonb_agg(to_jsonb(q) || jsonb_build_object('estado', (select k.estado from public.nexo_cuentas k where k.cuenta = q.cuenta),
          'otros', (select jsonb_agg(distinct o.usuario_key) from public.cobro_usos o where o.cuentas @> array[q.cuenta] and o.pc_codigo = v_pc and o.usuario_key <> v_u)) order by q.ultima desc)
        from (select u.cuentas[1] cuenta, max(u.titular) titular, count(*) veces, sum(u.monto) monto, max(u.creado) ultima
          from public.cobro_usos u where u.usuario_key = v_u and u.pc_codigo = v_pc and u.cuentas is not null group by u.cuentas[1] order by max(u.creado) desc limit 5) q), '[]'::jsonb),
    'titulares', coalesce((select jsonb_agg(q) from (select t.titular, t.veces, t.ultima from public.usuarios_titulares_vistos t where t.pc_codigo = v_pc and t.usuario_key = v_u order by t.ultima desc limit 5) q), '[]'::jsonb),
    'nombres', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'veces', veces, 'borrar_por', borrar_por) order by veces desc)
        from public.nexo_nombres where pc_codigo = v_pc and usuario_key = v_u and borrado_en is null), '[]'::jsonb),
    'grupo', (select case when cardinality(g) > 1 then to_jsonb(g) end from public._nexo_grupo(v_pc, v_u) g),
    'notas', coalesce((select jsonb_agg(x order by (x->>'en') desc) from (
        (select jsonb_build_object('id', id, 'en', creado, 'operador', operador, 'accion', accion, 'texto', coalesce(dato->>'texto', dato->>'motivo'), 'n', dato->'n') x
          from public.nexo_actividad where usuario_key = v_u and pc_codigo = v_pc and deshecho is null
            and accion in ('MENSAJE', 'NOTA', 'SIN_WSP', 'NO_QUIERE', 'HABILITAR', 'SALTO', 'REPORTE') order by creado desc limit 20)
        union all
        (select jsonb_build_object('en', ultimo_intento_at, 'operador', operador, 'accion', 'RECUPERACION', 'texto', nota) from public.reconexion_contactos c
          where c.pc_codigo = v_pc and c.usuario = v_u and c.ultimo_intento_at is not null and coalesce(c.nota, '') <> 'NEXO')) q), '[]'::jsonb));
end $f$;

-- ── Duplicados: el grupo entero, armado solo ──────────────────────────────────────────────────
create or replace function public.nexo_grupos_v1(p_secret text, p_pc_codigo text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v jsonb;
begin
  with recursive u as materialized (
    select * from public.cobro_usos where pc_codigo = v_pc and creado > now() - interval '90 days'),
  llaves as (
    select distinct usuario_key uk, 'C' || c k from u cross join lateral unnest(cuentas) c
    union select distinct usuario_key, 'T' || tit_clave from u where tit_clave is not null),
  pares as materialized (select distinct a.uk a, b.uk b from llaves a join llaves b on b.k = a.k and b.uk <> a.uk),
  dec as materialized (
    select p.a, p.b, (select k.decision from public.cobro_decisiones k where k.decision in ('MISMA_PERSONA', 'OTRA_PERSONA')
        and ((k.usuario_key = p.a and k.otro_usuario_key = p.b) or (k.usuario_key = p.b and k.otro_usuario_key = p.a)) order by k.creado desc limit 1) d from pares p),
  vivos as materialized (select a, b, d from dec where d is distinct from 'OTRA_PERSONA'),
  alcanza(a, b) as (select a, b from vivos union select x.a, y.b from alcanza x join vivos y on y.a = x.b),
  g as materialized (select a uk, least(a, min(b)) raiz from alcanza group by a),
  pend as (select distinct g.raiz from g join vivos w on w.a = g.uk where w.d is null),
  gs as materialized (
    select g.raiz, jsonb_agg(distinct g.uk) us from g join pend using (raiz) group by g.raiz having count(*) between 2 and 15),
  m as (select gs.raiz, u.* from gs join g using (raiz) join u on u.usuario_key = g.uk)
  select jsonb_build_object('ok', true, 'grupos', coalesce(jsonb_agg(x order by (x->>'plata')::numeric desc), '[]'::jsonb)) into v from (
    select jsonb_build_object(
      'usuarios', (select jsonb_agg(jsonb_build_object('usuario', q.usuario_key, 'titular', q.titular)) from
          (select distinct on (usuario_key) usuario_key, titular from m where m.raiz = gs.raiz order by usuario_key, creado desc) q),
      'plata', coalesce((select sum(monto) from m where m.raiz = gs.raiz and creado > now() - interval '30 days'), 0),
      'usos', (select jsonb_agg(jsonb_build_object('usuario', usuario_key, 'cuentas', cuentas, 'clave', tit_clave, 'en', creado, 'monto', monto, 'billetera', billetera, 'historial', historial_id) order by creado desc)
          from (select * from m where m.raiz = gs.raiz order by creado desc limit 80) q)) x
      from gs where exists (select 1 from m where m.raiz = gs.raiz and creado > now() - interval '30 days')) z;
  return v || jsonb_build_object('decididos', coalesce((select jsonb_agg(jsonb_build_array(q.usuario_key, q.otro_usuario_key)) from (select distinct k.usuario_key, k.otro_usuario_key from public.cobro_decisiones k
    where k.pc_codigo = v_pc and k.decision in ('MISMA_PERSONA', 'OTRA_PERSONA') and k.otro_usuario_key is not null limit 5000) q), '[]'::jsonb));
end $f$;

-- ── Confirmar: lo empezó otro operador ────────────────────────────────────────────────────────
create or replace function public.nexo_confirmar_v1(p_secret text, p_pc_codigo text, p_operador text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_op text := lower(btrim(coalesce(p_operador, ''))); v jsonb;
begin
  with ult as (
    select distinct on (u.cuentas[1]) u.cuentas[1] cuenta, u.usuario, u.usuario_key, u.titular, u.billetera, u.creado, u.monto, u.historial_id
      from public.cobro_usos u where u.pc_codigo = v_pc and u.creado > now() - interval '30 days' and u.cuentas is not null and coalesce(u.titular, '') <> ''
     order by u.cuentas[1], u.creado desc),
  c as (
    select ult.*, h.operador pago, k.estado, k.por1, k.en1, k.nombre1, k.por2, k.en2, k.nombre2, k.titular pedido
      from ult left join public.historial_ops h on h.id = ult.historial_id left join public.nexo_cuentas k on k.cuenta = ult.cuenta
     where coalesce(k.estado, 'SIN') in ('SIN', '1 DE 2', 'EN_DUDA')
       and lower(coalesce(k.por1, case when k.cuenta is null then h.operador end, '')) <> v_op and lower(coalesce(k.por2, '')) <> v_op)
  select jsonb_build_object('ok', true,
    'nombres', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'usuario', usuario_key, 'nombre', nombre, 'pidio', borrar_por, 'pedido', borrar_en, 'motivo', borrar_motivo,
        'alta_por', alta_por, 'alta', alta_en, 'monto', monto, 'billetera', billetera, 'movimiento', movimiento, 'veces', veces) order by borrar_en)
        from public.nexo_nombres where pc_codigo = v_pc and borrado_en is null and borrar_por is not null and lower(borrar_por) <> v_op), '[]'::jsonb),
    'total', (select count(*) from c),
    'cuentas', coalesce((select jsonb_agg(jsonb_build_object('cuenta', cuenta, 'usuario', usuario, 'titular', coalesce(pedido, titular), 'billetera', billetera, 'en', creado, 'monto', monto,
        'pago', pago, 'estado', coalesce(estado, 'SIN'), 'por1', por1, 'en1', en1, 'nombre1', nombre1, 'por2', por2, 'en2', en2, 'nombre2', nombre2)
        order by case estado when 'EN_DUDA' then 0 when '1 DE 2' then 1 else 2 end, creado desc)
        from (select * from c order by case estado when 'EN_DUDA' then 0 when '1 DE 2' then 1 else 2 end, creado desc limit 60) q), '[]'::jsonb)) into v;
  return v;
end $f$;

-- Lo que mira el cartel al abrirse: nombres para la carga, estado de la cuenta para el retiro, y si es de un grupo.
-- 29/12: y las cargas que le rechazaron en 24 h, para decir "otro turno le rechazó una igual" (medido: de las que vuelven con el
-- mismo monto después de un rechazo se acreditan entre 69 y 84 de cada 100; de las comunes, 96).
create or replace function public.nexo_cartel_v1(p_secret text, p_pc_codigo text, p_usuario text, p_cuenta text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_u text := lower(btrim(coalesce(p_usuario, ''))); v_c text := public._nodo_cuenta_norm(p_cuenta); g text[];
begin
  if v_c is not null then g := public._nexo_grupo(v_pc, v_u); end if;
  return jsonb_build_object('ok', true,
    'nombres', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'veces', veces, 'borrar_por', borrar_por) order by veces desc)
        from public.nexo_nombres where pc_codigo = v_pc and usuario_key = v_u and borrado_en is null), '[]'::jsonb),
    'cuenta', (select jsonb_build_object('estado', estado, 'por1', por1, 'en1', en1, 'nombre1', nombre1, 'solicitud1', solicitud1, 'por2', por2, 'en2', en2, 'nombre2', nombre2, 'titular', titular)
        from public.nexo_cuentas where cuenta = v_c),
    'grupo', case when cardinality(g) > 1 then to_jsonb(g) end,
    'rechazadas', case when v_c is null and v_u <> '' then (
        select jsonb_agg(jsonb_build_object('id', r.id, 'en', r.updated_at, 'monto', r.monto, 'por', r.tomada_por_operador_nombre,
                 'motivo', left(btrim(coalesce(r.metadata->>'motivo', '')), 160)) order by r.updated_at desc)
        from (select s.id, s.updated_at, s.monto, s.tomada_por_operador_nombre, s.metadata
              from public.landing_solicitudes s
              where upper(coalesce(s.pc_codigo, '')) = v_pc and lower(btrim(s.usuario)) = v_u
                and s.created_at > now() - interval '24 hours' and s.tipo = 'CARGA' and s.estado = 'RECHAZADA'
              order by s.created_at desc limit 4) r) end);
end $f$;

-- ── Lo que hace el operador ───────────────────────────────────────────────────────────────────
create or replace function public.nexo_hacer_v1(p_secret text, p_pc_codigo text, p_operador text, p_accion text, p_usuario text default null, p_dato jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare
  v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_op text := left(btrim(coalesce(p_operador, '')), 80); v_a text := upper(btrim(coalesce(p_accion, '')));
  v_u text := left(lower(btrim(coalesce(p_usuario, ''))), 100); d jsonb := coalesce(p_dato, '{}'::jsonb); v_antes jsonb; v_id bigint; v_x jsonb := '{}'::jsonb;
  f record; k public.nexo_cuentas; n public.nexo_nombres; us text[]; i int; j int; ids bigint[] := '{}'; v_cta text; v_nom text; v_igual boolean; v_dias int; v_via text;
begin
  if v_op = '' then return jsonb_build_object('ok', false, 'motivo', 'FALTA_OPERADOR'); end if;
  if length(d::text) > 6000 then return jsonb_build_object('ok', false, 'motivo', 'MUY_LARGO'); end if;
  if v_a in ('TOMAR', 'SOLTAR', 'MENSAJE', 'SIN_WSP', 'NO_QUIERE', 'HABILITAR', 'SALTO', 'NOTA', 'REPORTE', 'NOMBRE_ALTA', 'CUENTA') and v_u = '' then return jsonb_build_object('ok', false, 'motivo', 'FALTA_USUARIO'); end if;
  perform pg_advisory_xact_lock(hashtext('nexo_hacer'), hashtext(v_pc || coalesce(nullif(v_u, ''), v_a)));

  -- Al abrir la conversación queda tomado media hora: otro operador lo ve ocupado. Es la misma reserva que usa Recuperación.
  if v_a in ('TOMAR', 'SOLTAR') then
    if v_a = 'SOLTAR' then
      delete from public.reconexion_reservas where pc_codigo = v_pc and usuario = v_u and operador = v_op;
      return jsonb_build_object('ok', true);
    end if;
    insert into public.reconexion_reservas as z (pc_codigo, usuario, operador, tomado_at) values (v_pc, v_u, v_op, now())
    on conflict (pc_codigo, usuario) do update set operador = excluded.operador, tomado_at = now() where z.operador = excluded.operador or z.tomado_at < now() - interval '30 minutes';
    select operador into v_nom from public.reconexion_reservas where pc_codigo = v_pc and usuario = v_u;
    if v_nom is distinct from v_op then return jsonb_build_object('ok', false, 'motivo', 'LO_TIENE_OTRO', 'operador', v_nom); end if;
    return jsonb_build_object('ok', true);
  end if;

  if v_a in ('MENSAJE', 'SIN_WSP', 'NO_QUIERE', 'HABILITAR') then
    select * into f from public._nexo_uno(v_pc, v_u);
    if v_a = 'MENSAJE' then
      -- La PC puede tener su archivo unos minutos atrás: manda la última carga que conoce y acá se compara.
      if public._nexo_hoy(now()) - public._nexo_hoy(f.ultima) < 3 or f.ultima > to_timestamp(nullif(d->>'vista', '')::numeric) + interval '1 minute' then return jsonb_build_object('ok', false, 'motivo', 'YA_CARGO'); end if;
      if f.fuera is not null or f.mensajes >= 4 then return jsonb_build_object('ok', false, 'motivo', 'YA_NO_ESTA'); end if;
      if f.vuelve > now() then return jsonb_build_object('ok', false, 'motivo', 'YA_LE_ESCRIBIERON', 'operador', f.ultimo_operador); end if;
      if coalesce(d->>'canal', '') <> 'PUSH' and f.telefono is null then return jsonb_build_object('ok', false, 'motivo', 'SIN_TELEFONO'); end if;
      d := d - 'vista';
    end if;
    select jsonb_build_object('jugador', to_jsonb(q)) into v_antes from public.nexo_jugadores q where pc_codigo = v_pc and usuario_key = v_u;
    v_antes := coalesce(v_antes, '{}'::jsonb) || jsonb_build_object('contacto', (select to_jsonb(q) from public.reconexion_contactos q where q.pc_codigo = v_pc and q.usuario = v_u));
    if v_a = 'MENSAJE' then
      i := f.mensajes + 1; v_dias := (array[3, 7, 15, 0])[i];
      v_x := jsonb_build_object('n', i, 'vuelve', case when i < 4 then now() + make_interval(days => v_dias) end);
      insert into public.nexo_jugadores as t (pc_codigo, usuario_key, mensajes, ultimo_mensaje, vuelve, ultimo_operador)
      values (v_pc, v_u, i, now(), (v_x->>'vuelve')::timestamptz, v_op)
      on conflict (pc_codigo, usuario_key) do update set mensajes = excluded.mensajes, ultimo_mensaje = excluded.ultimo_mensaje, vuelve = excluded.vuelve, ultimo_operador = excluded.ultimo_operador;
    elsif v_a = 'HABILITAR' then
      update public.nexo_jugadores set estado = null, tel_sin_wsp = null where pc_codigo = v_pc and usuario_key = v_u;
      update public.reconexion_contactos set estado = 'CONTACTADO', updated_at = now() where pc_codigo = v_pc and usuario = v_u and estado = 'DESCARTADO';
    else
      insert into public.nexo_jugadores as t (pc_codigo, usuario_key, estado, tel_sin_wsp) values (v_pc, v_u, v_a, case when v_a = 'SIN_WSP' then f.telefono end)
      on conflict (pc_codigo, usuario_key) do update set estado = excluded.estado, tel_sin_wsp = excluded.tel_sin_wsp;
      v_x := jsonb_build_object('telefono', f.telefono, 'celular', f.celular);
    end if;
    -- Recuperación (Jugadores) lee esta tabla: así no se le escribe dos veces por dos lados.
    if v_a <> 'HABILITAR' then insert into public.reconexion_contactos as t (pc_codigo, usuario, estado, canal, nota, operador, intentos, ultimo_intento_at, reabrir_at)
    values (v_pc, v_u, case when v_a = 'MENSAJE' then 'CONTACTADO' else 'DESCARTADO' end, case when d->>'canal' = 'PUSH' then 'PUSH' else 'WHATSAPP' end, 'NEXO', v_op, coalesce(i, 1), now(), null)
    on conflict (pc_codigo, usuario) do update set estado = excluded.estado, canal = excluded.canal, nota = excluded.nota, operador = excluded.operador,
      intentos = excluded.intentos, ultimo_intento_at = excluded.ultimo_intento_at, reabrir_at = null, updated_at = now(); end if;
    d := d || v_x;

  elsif v_a in ('SALTO', 'NOTA', 'REPORTE') then
    if v_a <> 'SALTO' and btrim(coalesce(d->>'texto', '')) = '' then return jsonb_build_object('ok', false, 'motivo', 'FALTA_TEXTO'); end if;
    d := d || jsonb_build_object('texto', left(d->>'texto', 500));

  elsif v_a = 'REVISADO' then
    update public.nexo_actividad set dato = dato || jsonb_build_object('revisado', now(), 'revisado_por', v_op) where id = (d->>'id')::bigint and pc_codigo = v_pc;

  elsif v_a in ('GRUPO_MISMA', 'GRUPO_DISTINTAS') then
    select array_agg(distinct lower(btrim(x))) into us from jsonb_array_elements_text(d->'usuarios') x where btrim(x) <> '';
    if coalesce(cardinality(us), 0) not between 2 and 15 then return jsonb_build_object('ok', false, 'motivo', 'SIN_DATOS'); end if;
    for i in 1..cardinality(us) - 1 loop for j in i + 1..cardinality(us) loop
      insert into public.cobro_decisiones (pc_codigo, usuario_key, usuario, otro_usuario_key, tipo, decision, motivo, alerta, operador)
      values (v_pc, us[i], us[i], us[j], 'TITULAR', case when v_a = 'GRUPO_MISMA' then 'MISMA_PERSONA' else 'OTRA_PERSONA' end, nullif(left(d->>'texto', 300), ''), false, v_op) returning id into v_id;
      ids := ids || v_id;
    end loop; end loop;
    v_antes := jsonb_build_object('decisiones', to_jsonb(ids)); v_u := us[1];

  elsif v_a = 'CUENTA' then
    v_cta := public._nodo_cuenta_norm(d->>'cuenta'); v_nom := left(btrim(coalesce(d->>'nombre', '')), 120); v_via := case when d->>'via' = 'RETIRO' then 'RETIRO' else 'NEXO' end;
    if v_cta is null then return jsonb_build_object('ok', false, 'motivo', 'SIN_CUENTA'); end if;
    perform pg_advisory_xact_lock(hashtext('nexo_cuenta'), hashtext(v_cta));
    select * into k from public.nexo_cuentas where cuenta = v_cta;
    v_antes := jsonb_build_object('cuenta', v_cta, 'fila', case when k.cuenta is not null then to_jsonb(k) end);
    if coalesce(d->>'resultado', '') = 'NO_ENCUENTRO' then null;
    else
      -- En NEXO confirma siempre otro operador. En los retiros puede ser el mismo: hay 24 h en el medio.
      if v_via = 'NEXO' and lower(v_op) in (lower(coalesce(k.por1, '')), lower(coalesce(k.por2, ''))) then return jsonb_build_object('ok', false, 'motivo', 'TIENE_QUE_SER_OTRO'); end if;
      if v_via = 'RETIRO' and k.solicitud1 is not null and k.solicitud1 = nullif(d->>'solicitud', '')::bigint and k.estado = '1 DE 2' then return jsonb_build_object('ok', false, 'motivo', 'YA_LA_MIRASTE'); end if;
      v_igual := coalesce(d->>'resultado', '') = 'IGUAL' or public._nexo_nombre_igual(v_nom, coalesce(k.titular, d->>'titular'));
      if v_nom = '' then v_nom := coalesce(k.titular, d->>'titular'); end if;
      if k.cuenta is null then
        insert into public.nexo_cuentas (cuenta, pc_codigo, usuario_key, titular, estado, nombre1, por1, en1, via1, solicitud1)
        values (v_cta, v_pc, v_u, left(d->>'titular', 120), case when v_igual then '1 DE 2' else 'EN_DUDA' end, v_nom, v_op, now(), v_via, nullif(d->>'solicitud', '')::bigint) returning * into k;
      elsif k.estado = 'EN_DUDA' then
        update public.nexo_cuentas set estado = case when v_igual then 'VALIDADA' else 'OTRO_NOMBRE' end, nombre2 = v_nom, por2 = v_op, en2 = now(), via2 = v_via, cambiado = now() where cuenta = v_cta returning * into k;
      elsif k.estado = 'VALIDADA' and v_igual then null;
      else
        update public.nexo_cuentas set estado = case when v_igual then 'VALIDADA' else 'EN_DUDA' end, nombre2 = v_nom, por2 = v_op, en2 = now(), via2 = v_via,
          solicitud2 = nullif(d->>'solicitud', '')::bigint, cambiado = now() where cuenta = v_cta returning * into k;
      end if;
      v_x := jsonb_build_object('estado', k.estado, 'igual', v_igual);
      if not v_igual then
        v_x := v_x || jsonb_build_object('pagos', coalesce((select jsonb_agg(q) from (select u.usuario, u.creado en, u.monto, u.billetera, u.titular, h.operador
          from public.cobro_usos u left join public.historial_ops h on h.id = u.historial_id where u.cuentas @> array[v_cta] order by u.creado desc limit 3) q), '[]'::jsonb));
      end if;
    end if;
    d := (d || jsonb_build_object('cuenta', v_cta, 'nombre', v_nom)) || (v_x - 'pagos');

  elsif v_a = 'NOMBRE_ALTA' then
    v_nom := left(btrim(regexp_replace(coalesce(d->>'nombre', ''), '\s+', ' ', 'g')), 120);
    if length(v_nom) < 3 then return jsonb_build_object('ok', false, 'motivo', 'FALTA_NOMBRE'); end if;
    insert into public.nexo_nombres as t (pc_codigo, usuario_key, nombre, clave, alta_por, monto, billetera, movimiento)
    values (v_pc, v_u, upper(v_nom), coalesce(public._nodo_tit_norm(v_nom), lower(v_nom)), v_op, nullif(d->>'monto', '')::numeric, left(d->>'billetera', 80), nullif(d->>'movimiento', '')::timestamptz)
    on conflict (pc_codigo, usuario_key, clave) where borrado_en is null do update set veces = t.veces + 1 returning id into v_id;
    v_x := jsonb_build_object('nombre_id', v_id); d := d || v_x;

  elsif v_a in ('NOMBRE_BORRAR', 'NOMBRE_CONFIRMAR', 'NOMBRE_DEJAR', 'NOMBRE_RECUPERAR') then
    select * into n from public.nexo_nombres where id = (d->>'id')::bigint and pc_codigo = v_pc for update;
    if n.id is null then return jsonb_build_object('ok', false, 'motivo', 'YA_NO_ESTA'); end if;
    v_antes := jsonb_build_object('nombre', to_jsonb(n)); v_u := n.usuario_key;
    if v_a = 'NOMBRE_BORRAR' then
      if n.borrado_en is not null or n.borrar_por is not null then return jsonb_build_object('ok', false, 'motivo', 'YA_PEDIDO'); end if;
      update public.nexo_nombres set borrar_por = v_op, borrar_en = now(), borrar_motivo = left(d->>'texto', 300) where id = n.id;
    elsif v_a = 'NOMBRE_CONFIRMAR' then
      if n.borrar_por is null or n.borrado_en is not null then return jsonb_build_object('ok', false, 'motivo', 'YA_NO_ESTA'); end if;
      if lower(n.borrar_por) = lower(v_op) then return jsonb_build_object('ok', false, 'motivo', 'TIENE_QUE_SER_OTRO'); end if;
      update public.nexo_nombres set borrado_por = v_op, borrado_en = now() where id = n.id;
    elsif v_a = 'NOMBRE_DEJAR' then
      update public.nexo_nombres set borrar_por = null, borrar_en = null, borrar_motivo = null where id = n.id and borrado_en is null;
    else
      if exists (select 1 from public.nexo_nombres q where q.pc_codigo = v_pc and q.usuario_key = n.usuario_key and q.clave = n.clave and q.borrado_en is null) then return jsonb_build_object('ok', false, 'motivo', 'YA_ESTA'); end if;
      update public.nexo_nombres set borrado_por = null, borrado_en = null, borrar_por = null, borrar_en = null, borrar_motivo = null where id = n.id;
    end if;
    d := d || jsonb_build_object('nombre', n.nombre);
  else
    return jsonb_build_object('ok', false, 'motivo', 'ACCION_DESCONOCIDA');
  end if;

  insert into public.nexo_actividad (pc_codigo, operador, accion, usuario_key, dato, antes) values (v_pc, v_op, v_a, nullif(v_u, ''), d, v_antes) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id) || v_x;
end $f$;

-- Deshacer lo último, sólo quien lo hizo y dentro de los 15 minutos.
create or replace function public.nexo_deshacer_v1(p_secret text, p_pc_codigo text, p_operador text, p_id bigint) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); a public.nexo_actividad;
begin
  select * into a from public.nexo_actividad where id = p_id and pc_codigo = v_pc for update;
  if a.id is null or a.deshecho is not null or lower(a.operador) <> lower(btrim(coalesce(p_operador, ''))) or a.creado < now() - interval '15 minutes'
     or exists (select 1 from public.nexo_actividad b where b.id > a.id and b.deshecho is null and b.pc_codigo = v_pc
                  and (b.usuario_key = a.usuario_key or (a.accion = 'CUENTA' and b.accion = 'CUENTA' and b.dato->>'cuenta' = a.dato->>'cuenta'))
                  and b.accion not in ('NOTA', 'SALTO', 'REPORTE')) then
    return jsonb_build_object('ok', false, 'motivo', 'NO_SE_PUEDE');
  end if;
  if a.accion in ('MENSAJE', 'SIN_WSP', 'NO_QUIERE', 'HABILITAR') then
    delete from public.nexo_jugadores where pc_codigo = v_pc and usuario_key = a.usuario_key;
    if jsonb_typeof(a.antes->'jugador') = 'object' then insert into public.nexo_jugadores select * from jsonb_populate_record(null::public.nexo_jugadores, a.antes->'jugador'); end if;
    if jsonb_typeof(a.antes->'contacto') = 'object' then
      update public.reconexion_contactos t set estado = o.estado, canal = o.canal, nota = o.nota, operador = o.operador, intentos = o.intentos,
        ultimo_intento_at = o.ultimo_intento_at, reabrir_at = o.reabrir_at, updated_at = o.updated_at
        from jsonb_populate_record(null::public.reconexion_contactos, a.antes->'contacto') o where t.pc_codigo = v_pc and t.usuario = a.usuario_key;
    else delete from public.reconexion_contactos where pc_codigo = v_pc and usuario = a.usuario_key and nota = 'NEXO'; end if;
  elsif a.accion in ('GRUPO_MISMA', 'GRUPO_DISTINTAS') then
    delete from public.cobro_decisiones where id in (select x::bigint from jsonb_array_elements_text(a.antes->'decisiones') x) and operador = a.operador;
  elsif a.accion = 'CUENTA' then
    delete from public.nexo_cuentas where cuenta = a.antes->>'cuenta';
    if jsonb_typeof(a.antes->'fila') = 'object' then insert into public.nexo_cuentas select * from jsonb_populate_record(null::public.nexo_cuentas, a.antes->'fila'); end if;
  elsif a.accion in ('NOMBRE_BORRAR', 'NOMBRE_CONFIRMAR', 'NOMBRE_DEJAR') then
    update public.nexo_nombres t set borrar_por = o.borrar_por, borrar_en = o.borrar_en, borrar_motivo = o.borrar_motivo, borrado_por = o.borrado_por, borrado_en = o.borrado_en
      from jsonb_populate_record(null::public.nexo_nombres, a.antes->'nombre') o where t.id = o.id;
  elsif a.accion not in ('SALTO', 'NOTA', 'REPORTE') then return jsonb_build_object('ok', false, 'motivo', 'NO_SE_PUEDE');
  end if;
  update public.nexo_actividad set deshecho = now() where id = a.id;
  return jsonb_build_object('ok', true);
end $f$;

-- ── Teléfonos ─────────────────────────────────────────────────────────────────────────────────
create or replace function public.nexo_tandas_v1(p_secret text, p_pc_codigo text, p_tanda bigint default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_t bigint;
begin
  select id into v_t from public.nexo_tandas where pc_codigo = v_pc and (p_tanda is null or id = p_tanda) order by id desc limit 1;
  return jsonb_build_object('ok', true,
    'tandas', coalesce((select jsonb_agg(q) from (select t.id, t.numero, t.operador, t.celular, t.creado, count(f.*) cantidad, count(f.wsp) revisados
        from public.nexo_tandas t left join public.nexo_tanda_filas f on f.tanda_id = t.id where t.pc_codigo = v_pc group by t.id order by t.id desc limit 12) q), '[]'::jsonb),
    'tanda', v_t,
    'filas', coalesce((select jsonb_agg(jsonb_build_object('telefono', telefono, 'usuario', usuario, 'ultima', ultima, 'wsp', wsp, 'suyo', suyo, 'por', marcado_por) order by ultima desc nulls last, usuario_key)
        from public.nexo_tanda_filas where tanda_id = v_t), '[]'::jsonb),
    'borrar', coalesce((select jsonb_agg(q) from (select t.celular, count(distinct f.telefono) cantidad, jsonb_agg(distinct f.telefono) telefonos
        from public.nexo_tanda_filas f join public.nexo_tandas t on t.id = f.tanda_id where f.pc_codigo = v_pc and f.wsp = 'NO' and f.borrado_en is null group by t.celular) q), '[]'::jsonb));
end $f$;

create or replace function public.nexo_tanda_lista_v1(p_secret text, p_pc_codigo text, p_operador text, p_cantidad int, p_cuales int, p_celular text, p_usuarios text[] default null, p_ultimas bigint[] default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_id bigint; v_n int; v_cel text := left(btrim(coalesce(p_celular, '')), 60); v_c int := least(greatest(coalesce(p_cantidad, 100), 10), 500); v_hay int;
begin
  if v_cel = '' then return jsonb_build_object('ok', false, 'motivo', 'FALTA_CELULAR'); end if;
  if btrim(coalesce(p_operador, '')) = '' then return jsonb_build_object('ok', false, 'motivo', 'FALTA_OPERADOR'); end if;
  if coalesce(cardinality(p_usuarios), 0) > 6000 or (coalesce(p_cuales, 0) < 2 and coalesce(cardinality(p_usuarios), 0) = 0) then return jsonb_build_object('ok', false, 'motivo', 'NO_QUEDAN'); end if;
  perform pg_advisory_xact_lock(hashtext('nexo_tanda'), hashtext(v_pc));
  insert into public.nexo_tandas (pc_codigo, numero, operador, celular, cuales)
  values (v_pc, coalesce((select max(numero) from public.nexo_tandas where pc_codigo = v_pc), 0) + 1, left(btrim(p_operador), 80), v_cel, coalesce(p_cuales, 0)) returning id, numero into v_id, v_n;
  if coalesce(p_cuales, 0) < 2 then
    insert into public.nexo_tanda_filas (tanda_id, telefono, pc_codigo, usuario_key, usuario, ultima)
    select v_id, q.tel, v_pc, q.uk, q.u, q.ultima from (
      select distinct on (t.tel) t.tel, lower(btrim(p.u)) uk, btrim(p.u) u, to_timestamp(p.t) ultima, p.n
        from unnest(p_usuarios, p_ultimas) with ordinality p(u, t, n)
        cross join lateral (select right(regexp_replace(x.telefono_canon, '\D', '', 'g'), 10) tel from public.usuarios_portal_vinculos x where lower(btrim(x.usuario)) = lower(btrim(p.u)) and x.pc_codigo = v_pc
            and coalesce(x.estado_vinculo, '') <> 'DUPLICADO' and x.reemplazado_por is null and length(regexp_replace(coalesce(x.telefono_canon, ''), '\D', '', 'g')) >= 10 order by x.id desc limit 1) t
       where not exists (select 1 from public.nexo_tanda_filas f where f.pc_codigo = v_pc and f.telefono = t.tel) order by t.tel, p.n) q order by q.n limit v_c;
  else
    -- "El resto": los que nunca cargaron, primero los últimos que se registraron.
    insert into public.nexo_tanda_filas (tanda_id, telefono, pc_codigo, usuario_key, usuario)
    select v_id, right(regexp_replace(x.telefono_canon, '\D', '', 'g'), 10), v_pc, lower(btrim(x.usuario)), btrim(x.usuario) from public.usuarios_portal_vinculos x
     where x.pc_codigo = v_pc and coalesce(x.estado_vinculo, '') <> 'DUPLICADO' and x.reemplazado_por is null and length(regexp_replace(coalesce(x.telefono_canon, ''), '\D', '', 'g')) >= 10
       and not exists (select 1 from public.nexo_tanda_filas f where f.pc_codigo = v_pc and f.telefono = right(regexp_replace(x.telefono_canon, '\D', '', 'g'), 10))
       and not exists (select 1 from public.historial_ops h where lower(btrim(h.usuario)) = lower(btrim(x.usuario)) and h.pc_codigo = v_pc and h.tipo = 'CARGA' and h.estado = 'OK')
       and not exists (select 1 from public.agente_operaciones_importadas a where a.pc_codigo = v_pc and a.alias_norm = lower(btrim(x.usuario)))
     order by x.id desc limit v_c on conflict do nothing;
  end if;
  get diagnostics v_hay = row_count;
  if v_hay = 0 then delete from public.nexo_tandas where id = v_id; return jsonb_build_object('ok', false, 'motivo', 'NO_QUEDAN'); end if;
  insert into public.nexo_actividad (pc_codigo, operador, accion, dato) values (v_pc, left(btrim(p_operador), 80), 'TANDA', jsonb_build_object('tanda', v_id, 'numero', v_n));
  return jsonb_build_object('ok', true, 'tanda', v_id, 'numero', v_n);
end $f$;

-- p_wsp: 'SI', 'NO' o null (sin revisar). p_borrados = ya se sacaron del celular los que no tienen WhatsApp.
create or replace function public.nexo_tel_marcar_v1(p_secret text, p_pc_codigo text, p_operador text, p_tanda bigint, p_telefono text, p_wsp text, p_suyo boolean default false, p_borrados text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); f public.nexo_tanda_filas; v_op text := left(btrim(coalesce(p_operador, '')), 80); v_cel text; v_n int;
begin
  if v_op = '' then return jsonb_build_object('ok', false, 'motivo', 'FALTA_OPERADOR'); end if;
  if p_borrados is not null then
    update public.nexo_tanda_filas x set borrado_en = now() from public.nexo_tandas t where t.id = x.tanda_id and t.pc_codigo = v_pc and t.celular = p_borrados and x.wsp = 'NO' and x.borrado_en is null;
    get diagnostics v_n = row_count;
    insert into public.nexo_actividad (pc_codigo, operador, accion, dato) values (v_pc, v_op, 'TEL_BORRADOS', jsonb_build_object('celular', p_borrados, 'cantidad', v_n));
    return jsonb_build_object('ok', true, 'cantidad', v_n);
  end if;
  update public.nexo_tanda_filas set wsp = case when p_wsp in ('SI', 'NO') then p_wsp end, suyo = coalesce(p_suyo, false) and p_wsp = 'SI', marcado_por = v_op, marcado_en = now(), borrado_en = null
   where tanda_id = p_tanda and telefono = p_telefono and pc_codigo = v_pc returning * into f;
  if f.telefono is null then return jsonb_build_object('ok', false, 'motivo', 'YA_NO_ESTA'); end if;
  select celular into v_cel from public.nexo_tandas where id = p_tanda;
  insert into public.nexo_jugadores as t (pc_codigo, usuario_key, celular, estado, tel_sin_wsp)
  values (v_pc, f.usuario_key, v_cel, case when f.wsp = 'NO' then 'SIN_WSP' end, case when f.wsp = 'NO' then f.telefono end)
  on conflict (pc_codigo, usuario_key) do update set celular = excluded.celular,
    estado = case when t.estado = 'NO_QUIERE' then t.estado else excluded.estado end, tel_sin_wsp = excluded.tel_sin_wsp;
  return jsonb_build_object('ok', true);
end $f$;

-- ── Equipo: lo que tiene que mirar el encargado ───────────────────────────────────────────────
create or replace function public.nexo_equipo_v1(p_secret text, p_pc_codigo text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v jsonb;
begin
  -- "Ya lo vi" saca el renglón. Si después cambia (otro operador miró la cuenta), vuelve a aparecer.
  with vistos as materialized (select dato->>'clave' clave, max(creado) en from public.nexo_actividad
     where pc_codigo = v_pc and accion = 'REVISADO' and deshecho is null and creado > now() - interval '31 days' and dato ? 'clave' group by 1)
  select jsonb_build_object('ok', true,
    'mirar', coalesce((select jsonb_agg(q order by q.en desc) from (
        (select null::bigint id, 'C:' || cuenta clave, 'DUDA' tipo, cambiado en, usuario_key usuario, cuenta, jsonb_build_object('nombre1', nombre1, 'por1', por1, 'nombre2', nombre2, 'por2', por2, 'titular', titular, 'estado', estado) dato
           from public.nexo_cuentas where pc_codigo = v_pc and estado in ('EN_DUDA', 'OTRO_NOMBRE') and cambiado > now() - interval '30 days' order by cambiado desc limit 20)
        union all (select null, 'D:' || id, 'SIN_MOTIVO', creado, usuario, cuenta, jsonb_build_object('por', operador, 'monto', monto, 'otro', otro_usuario_key) from public.cobro_decisiones
           where pc_codigo = v_pc and decision = 'PAGADO_SIN_MOTIVO' and creado > now() - interval '7 days' order by creado desc limit 20)
        union all (select id, 'A:' || id, 'REPORTE', creado, usuario_key, null, jsonb_build_object('por', operador, 'texto', dato->>'texto', 'sobre', dato->>'sobre') from public.nexo_actividad
           where pc_codigo = v_pc and creado > now() - interval '30 days' and deshecho is null and accion = 'REPORTE' and not (dato ? 'revisado') order by creado desc limit 40)
        union all (select id, 'N:' || id, 'NOMBRE_BORRADO', borrado_en, usuario_key, null, jsonb_build_object('nombre', nombre, 'por1', borrar_por, 'por2', borrado_por, 'motivo', borrar_motivo) from public.nexo_nombres
           where pc_codigo = v_pc and borrado_en > now() - interval '7 days')) q
      where not exists (select 1 from vistos w where w.clave = q.clave and w.en > q.en)), '[]'::jsonb)) into v;
  return v;
end $f$;

-- ── "No la veo": el pedido espera al jugador 5 minutos en vez de rechazarse ─────────────────────
-- El estado de la solicitud NO cambia: para las versiones viejas de NODO y para todo lo demás sigue abierta como estaba.
create or replace function public.nexo_espera_abrir_v1(p_secret text, p_pc_codigo text, p_solicitud_id bigint, p_operador text) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); s public.landing_solicitudes; e jsonb;
begin
  if not exists (select 1 from public.nexo_oficinas where pc_codigo = v_pc and espera) then return jsonb_build_object('ok', false, 'motivo', 'APAGADO'); end if;
  select * into s from public.landing_solicitudes where id = p_solicitud_id and pc_codigo = v_pc for update;
  if s.id is null or upper(coalesce(s.tipo, '')) <> 'CARGA' or upper(coalesce(s.estado, '')) not in ('PENDIENTE', 'EN_REVISION') then return jsonb_build_object('ok', false, 'motivo', 'YA_NO_ESTA'); end if;
  e := s.metadata->'espera';
  if (e->>'vence')::timestamptz > now() and coalesce(e->>'respuesta', '') <> 'YA' then return jsonb_build_object('ok', true, 'espera', e); end if;
  if coalesce((e->>'n')::int, 0) >= 2 then return jsonb_build_object('ok', false, 'motivo', 'YA_DOS_VECES'); end if;
  e := jsonb_build_object('n', coalesce((e->>'n')::int, 0) + 1, 'desde', now(), 'vence', now() + interval '5 minutes', 'por', left(btrim(coalesce(p_operador, '')), 80));
  update public.landing_solicitudes set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('espera', e), updated_at = now() where id = s.id;
  return jsonb_build_object('ok', true, 'espera', e);
end $f$;

-- La llama el Portal con los datos del propio jugador, igual que al cancelar. p_respuesta null = sólo preguntar.
create or replace function public.landing_carga_espera_v1(p_public_code text, p_usuario text, p_solicitud_id bigint, p_respuesta text default null, p_nombre text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare s record; e jsonb; v_r text := upper(btrim(coalesce(p_respuesta, ''))); v_nom text := left(btrim(regexp_replace(coalesce(p_nombre, ''), '[<>\s]+', ' ', 'g')), 80); v_viva boolean;
begin
  select l.id, l.estado, l.metadata, o.espera into s from public.landing_solicitudes l
    join public.landing_rutas_publicas r on r.public_code = btrim(coalesce(p_public_code, '')) and upper(r.pc_codigo) = upper(l.pc_codigo)
    left join public.nexo_oficinas o on o.pc_codigo = upper(l.pc_codigo)
   where l.id = p_solicitud_id and lower(btrim(coalesce(l.usuario, ''))) = lower(btrim(coalesce(p_usuario, ''))) and upper(l.tipo) = 'CARGA' limit 1;
  if s.id is null then return jsonb_build_object('ok', false); end if;
  if not coalesce(s.espera, false) then return jsonb_build_object('ok', true, 'activa', false); end if;
  e := s.metadata->'espera';
  v_viva := e is not null and (e->>'vence')::timestamptz > now() and coalesce(e->>'respuesta', '') <> 'YA' and upper(s.estado) in ('PENDIENTE', 'EN_REVISION');
  if v_viva and v_r in ('YA', 'NO') then
    -- "Todavía no la hice" suma 5 minutos una sola vez, para que alcance a transferir.
    e := e || jsonb_build_object('respuesta', v_r, 'respondio', now())
           || case when v_r = 'NO' and not (e ? 'respuesta') then jsonb_build_object('vence', now() + interval '10 minutes') else '{}'::jsonb end
           || case when v_nom <> '' then jsonb_build_object('nombre', v_nom) else '{}'::jsonb end;
    update public.landing_solicitudes set metadata = metadata || jsonb_build_object('espera', e), updated_at = now()
     where id = s.id and upper(estado) in ('PENDIENTE', 'EN_REVISION');
    v_viva := v_r <> 'YA';
  end if;
  return jsonb_build_object('ok', true, 'activa', true, 'esperando', v_viva, 'respuesta', e->>'respuesta',
    'segundos', case when v_viva then greatest(0, extract(epoch from (e->>'vence')::timestamptz - now()))::int end);
end $f$;

-- ── permisos ──────────────────────────────────────────────────────────────────────────────────
do $$ declare r record; begin
  for r in select p.oid::regprocedure f, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname ~ '^_?nexo_' or p.proname = 'landing_carga_espera_v1') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    if r.proname !~ '^_' then execute format('grant execute on function %s to anon, authenticated', r.f); end if;
  end loop;
end $$;

-- ── días del agente ──────────────────────────────────────────────────────────────
-- Un día vale por lo importado del agente si en NODO está menos del 85 % de sus cargas. Se calcula una vez por oficina.
insert into public.nexo_oficinas (pc_codigo, agente_dias)
with a as (select upper(pc_codigo) pc, (fecha at time zone 'UTC')::date d, count(*) n from public.agente_operaciones_importadas where tipo = 'Deposito de un jugador' and estado = 'DONE' and cantidad > 0 group by 1, 2),
h as (select upper(pc_codigo) pc, public._nexo_hoy(created_at) d, count(*) n from public.historial_ops where tipo = 'CARGA' and estado = 'OK' and monto > 0 and reversion_de is null and coalesce(origen, '') <> 'PROMO_BONO' group by 1, 2)
select a.pc, array_agg(a.d order by a.d) from a left join h using (pc, d) where coalesce(h.n, 0) < a.n * 0.85 and btrim(coalesce(a.pc, '')) <> '' group by a.pc
on conflict (pc_codigo) do update set agente_dias = excluded.agente_dias;
