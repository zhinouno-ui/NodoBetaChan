-- NEXO: los textos de la oficina, notificaciones a varios y unir usuarios (Juan, 29/12/2026).
--   "la idea era generar un texto el cual se ingrese manualmente y enviar en formato de plantillas múltiples"
--   "en nexo faltaría el cambio entre unificar usuarios, hoy en día el botón es más decorativo, debería de resolver y explicarlo"
--
-- Todo es NUEVO salvo dos funciones de NEXO que suman un dato y conservan los de siempre: nexo_cartel_v1 ('unido') y
-- nexo_ficha_v1 ('avisos'). Un NODO anterior los ignora. No cambia ninguna función que usen las oficinas sin NEXO.
-- Foto previa (md5 de pg_get_functiondef): nexo_cartel_v1 168833c67ceef7a1f918cda9c0de34ed, nexo_ficha_v1 0d52b26644fcc0e86f02919df99b6c1f.
-- Vuelta atrás: nexo-textos-y-unir-vuelta-atras.sql. Va después de nexo-apartado.sql y nexo-avisos.sql.

create table if not exists public.nexo_textos (
  id bigint generated always as identity primary key, pc_codigo text not null, titulo text not null default '', texto text not null,
  creado timestamptz not null default now(), creado_por text not null, cambiado timestamptz, cambiado_por text, sacado timestamptz, sacado_por text);
create index if not exists nexo_textos_pc on public.nexo_textos (pc_codigo) where sacado is null;

-- Un envío a varios: con qué textos (como estaban en ese momento) y a cada uno cuál le tocó y si le llegó.
create table if not exists public.nexo_avisos (
  id bigint generated always as identity primary key, creado timestamptz not null default now(), pc_codigo text not null, operador text not null,
  a_quien text not null default '', textos jsonb not null, elegidos int not null, llegaron int not null default 0, no_llegaron int not null default 0,
  terminado timestamptz, actividad bigint);
create index if not exists nexo_avisos_pc on public.nexo_avisos (pc_codigo, creado desc);
create table if not exists public.nexo_aviso_envios (
  aviso_id bigint not null references public.nexo_avisos(id) on delete cascade, usuario_key text not null, pc_codigo text not null, texto_id bigint not null,
  en timestamptz not null default now(), llego boolean, primary key (aviso_id, usuario_key));
create index if not exists nexo_aviso_envios_de on public.nexo_aviso_envios (pc_codigo, usuario_key, en desc);

-- Los usuarios de una misma persona: cuál queda y cuáles son los viejos. "antes" es cómo estaba todo, para poder separarlos.
create table if not exists public.nexo_unidos (
  id bigint generated always as identity primary key, creado timestamptz not null default now(), pc_codigo text not null, operador text not null,
  queda text not null, viejo text not null, cerrado boolean not null default false, antes jsonb not null default '{}'::jsonb, actividad bigint,
  separado timestamptz, separado_por text);
create unique index if not exists nexo_unidos_uno on public.nexo_unidos (pc_codigo, viejo) where separado is null;
create index if not exists nexo_unidos_queda on public.nexo_unidos (pc_codigo, queda) where separado is null;
create index if not exists upv_duplicados on public.usuarios_portal_vinculos (pc_codigo) where estado_vinculo = 'DUPLICADO';

do $$ declare t text; begin
  foreach t in array array['nexo_textos', 'nexo_avisos', 'nexo_aviso_envios', 'nexo_unidos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ── Los textos de la oficina ──────────────────────────────────────────────────────────────────
create or replace function public._nexo_textos(p_pc text) returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'titulo', t.titulo, 'texto', t.texto, 'por', coalesce(t.cambiado_por, t.creado_por), 'en', coalesce(t.cambiado, t.creado),
      'ultima', (select max(a.creado) from public.nexo_avisos a where a.pc_codigo = p_pc and a.llegaron > 0 and a.textos @> jsonb_build_array(jsonb_build_object('id', t.id)))) order by t.id), '[]'::jsonb)
    from public.nexo_textos t where t.pc_codigo = p_pc and t.sacado is null
$f$;

create or replace function public.nexo_textos_v1(p_secret text, p_pc_codigo text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo);
begin
  return jsonb_build_object('ok', true, 'textos', public._nexo_textos(v_pc));
end $f$;

-- Escribir uno nuevo (p_id vacío), cambiarlo, sacarlo (p_sacar) o volver a ponerlo. Sacarlo no lo borra: queda quién y cuándo.
create or replace function public.nexo_texto_guardar_v1(p_secret text, p_pc_codigo text, p_operador text, p_id bigint default null, p_titulo text default null, p_texto text default null, p_sacar boolean default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare
  v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_op text := left(btrim(coalesce(p_operador, '')), 80); t public.nexo_textos; v_antes jsonb; v_a text;
  v_ti text := left(btrim(regexp_replace(regexp_replace(coalesce(p_titulo, ''), '[<>]', '', 'g'), '\s+', ' ', 'g')), 60);
  v_tx text := left(btrim(regexp_replace(coalesce(p_texto, ''), '[<>]', '', 'g')), 500);
begin
  if v_op = '' then return jsonb_build_object('ok', false, 'motivo', 'FALTA_OPERADOR'); end if;
  perform pg_advisory_xact_lock(hashtext('nexo_textos'), hashtext(v_pc));
  if p_id is not null then
    select * into t from public.nexo_textos where id = p_id and pc_codigo = v_pc for update;
    if t.id is null then return jsonb_build_object('ok', false, 'motivo', 'YA_NO_ESTA'); end if;
    v_antes := to_jsonb(t);
  end if;
  if p_sacar is not null then
    if t.id is null then return jsonb_build_object('ok', false, 'motivo', 'YA_NO_ESTA'); end if;
    update public.nexo_textos set sacado = case when p_sacar then now() end, sacado_por = case when p_sacar then v_op end where id = t.id;
    v_a := case when p_sacar then 'TEXTO_SACAR' else 'TEXTO_VOLVER' end; v_ti := t.titulo; v_tx := t.texto;
  else
    if length(v_tx) < 5 then return jsonb_build_object('ok', false, 'motivo', 'FALTA_TEXTO'); end if;
    if exists (select 1 from public.nexo_textos where pc_codigo = v_pc and sacado is null and texto = v_tx and titulo = v_ti and id is distinct from t.id) then return jsonb_build_object('ok', false, 'motivo', 'TEXTO_REPETIDO'); end if;
    if t.id is null then
      if (select count(*) from public.nexo_textos where pc_codigo = v_pc and sacado is null) >= 40 then return jsonb_build_object('ok', false, 'motivo', 'MUCHOS_TEXTOS'); end if;
      insert into public.nexo_textos (pc_codigo, titulo, texto, creado_por) values (v_pc, v_ti, v_tx, v_op) returning * into t; v_a := 'TEXTO_ALTA';
    else
      update public.nexo_textos set titulo = v_ti, texto = v_tx, cambiado = now(), cambiado_por = v_op, sacado = null, sacado_por = null where id = t.id; v_a := 'TEXTO_CAMBIO';
    end if;
  end if;
  insert into public.nexo_actividad (pc_codigo, operador, accion, dato, antes) values (v_pc, v_op, v_a, jsonb_build_object('motivo', left(coalesce(nullif(v_ti, ''), v_tx), 60), 'texto_id', t.id), v_antes);
  return jsonb_build_object('ok', true, 'id', t.id, 'textos', public._nexo_textos(v_pc));
end $f$;

-- ── Notificar a varios ────────────────────────────────────────────────────────────────────────
-- Con p_prueba dice a quiénes les llegaría y cuál le toca a cada uno, sin anotar nada: es lo que se ve antes de confirmar.
-- A cada uno le va uno solo, distinto del último que recibió. Quedan afuera los que no tienen las notificaciones prendidas en
-- esta oficina, los que no quieren mensajes, los bloqueados o reemplazados y los que ya recibieron algo en las últimas 20 horas.
create or replace function public.nexo_avisar_v1(p_secret text, p_pc_codigo text, p_operador text, p_textos bigint[], p_usuarios text[], p_a text default null, p_prueba boolean default true) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare
  v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_op text := left(btrim(coalesce(p_operador, '')), 80); v_a text := left(btrim(coalesce(p_a, '')), 60);
  v_ids bigint[]; v_t jsonb; v_env jsonb; v_fuera jsonb; v_id bigint; v_act bigint; v_n int;
begin
  if v_op = '' then return jsonb_build_object('ok', false, 'motivo', 'FALTA_OPERADOR'); end if;
  if coalesce(cardinality(p_usuarios), 0) not between 1 and 9000 then return jsonb_build_object('ok', false, 'motivo', 'NADIE'); end if;
  select array_agg(id order by id), jsonb_agg(jsonb_build_object('id', id, 'titulo', titulo, 'texto', texto) order by id) into v_ids, v_t
    from public.nexo_textos where pc_codigo = v_pc and sacado is null and id = any(coalesce(p_textos, '{}'));
  if v_ids is null then return jsonb_build_object('ok', false, 'motivo', 'FALTA_TEXTO'); end if;
  if not coalesce(p_prueba, true) then perform pg_advisory_xact_lock(hashtext('nexo_avisar'), hashtext(v_pc)); end if;
  with q as materialized (select distinct lower(btrim(u)) uk from unnest(p_usuarios) u where btrim(coalesce(u, '')) <> ''),
  s as materialized (
    select q.uk, case
      when not exists (select 1 from public.push_subscriptions p where lower(btrim(p.usuario)) = q.uk and coalesce(p.activa, true) = true and upper(coalesce(p.pc_codigo, '')) = v_pc) then 'SIN_AVISOS'
      -- El servicio de avisos busca por usuario: si el mismo nombre existe en otra oficina, le llegaría a los dos.
      when exists (select 1 from public.push_subscriptions p where lower(btrim(p.usuario)) = q.uk and coalesce(p.activa, true) = true and upper(coalesce(p.pc_codigo, '')) <> v_pc) then 'OTRA_OFICINA'
      when exists (select 1 from public.usuarios_portal_vinculos x where x.pc_codigo = v_pc and lower(btrim(x.usuario)) = q.uk and x.estado_vinculo = 'BLOQUEADO') then 'NO_OPERA'
      when exists (select 1 from public.usuarios_portal_vinculos x where x.pc_codigo = v_pc and lower(btrim(x.usuario)) = q.uk and x.estado_vinculo = 'DUPLICADO')
        and not exists (select 1 from public.usuarios_portal_vinculos x where x.pc_codigo = v_pc and lower(btrim(x.usuario)) = q.uk and coalesce(x.estado_vinculo, '') <> 'DUPLICADO') then 'NO_OPERA'
      when exists (select 1 from public.nexo_jugadores k where k.pc_codigo = v_pc and k.usuario_key = q.uk and k.estado = 'NO_QUIERE') then 'NO_QUIERE'
      when exists (select 1 from public.nexo_aviso_envios e where e.pc_codigo = v_pc and e.usuario_key = q.uk and e.en > now() - interval '20 hours' and (e.llego or (e.llego is null and e.en > now() - interval '30 minutes')))
        or exists (select 1 from public.nexo_jugadores k where k.pc_codigo = v_pc and k.usuario_key = q.uk and k.ultimo_mensaje > now() - interval '20 hours') then 'HOY' end fuera from q),
  e as materialized (
    select s.uk, (row_number() over (order by md5(s.uk || v_ids::text || public._nexo_hoy(now())::text)) - 1)::int n,
        (select x.texto_id from public.nexo_aviso_envios x where x.pc_codigo = v_pc and x.usuario_key = s.uk and x.llego order by x.en desc limit 1) ult from s where s.fuera is null),
  a as materialized (
    select e.uk, v_ids[1 + (e.n + case when cardinality(v_ids) > 1 and v_ids[1 + e.n % cardinality(v_ids)] = e.ult then 1 else 0 end) % cardinality(v_ids)] tx from e)
  select (select jsonb_agg(jsonb_build_array(uk, tx) order by uk) from a), (select jsonb_object_agg(z.fuera, z.c) from (select fuera, count(*) c from s where fuera is not null group by 1) z) into v_env, v_fuera;
  v_n := coalesce(jsonb_array_length(v_env), 0);
  if v_n = 0 then return jsonb_build_object('ok', false, 'motivo', 'NADIE', 'fuera', coalesce(v_fuera, '{}'::jsonb)); end if;
  if coalesce(p_prueba, true) then return jsonb_build_object('ok', true, 'envios', v_env, 'fuera', coalesce(v_fuera, '{}'::jsonb), 'textos', v_t); end if;
  insert into public.nexo_actividad (pc_codigo, operador, accion, dato) values (v_pc, v_op, 'AVISO', jsonb_build_object('motivo', v_n || case when v_a <> '' then ' (' || v_a || ')' else '' end, 'cantidad', v_n)) returning id into v_act;
  insert into public.nexo_avisos (pc_codigo, operador, a_quien, textos, elegidos, actividad) values (v_pc, v_op, v_a, v_t, v_n, v_act) returning id into v_id;
  insert into public.nexo_aviso_envios (aviso_id, usuario_key, pc_codigo, texto_id) select v_id, x->>0, v_pc, (x->>1)::bigint from jsonb_array_elements(v_env) x;
  return jsonb_build_object('ok', true, 'aviso', v_id, 'envios', v_env, 'fuera', coalesce(v_fuera, '{}'::jsonb), 'textos', v_t);
end $f$;

-- A quiénes les llegó, de a tandas mientras se manda. Al terminar (o al pararlo) los que no salieron quedan libres para otro día.
create or replace function public.nexo_avisar_fin_v1(p_secret text, p_pc_codigo text, p_operador text, p_aviso bigint, p_si text[] default null, p_no text[] default null, p_termino boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); a public.nexo_avisos; v_si int; v_no int;
begin
  select * into a from public.nexo_avisos where id = p_aviso and pc_codigo = v_pc for update;
  if a.id is null or lower(a.operador) <> lower(btrim(coalesce(p_operador, ''))) then return jsonb_build_object('ok', false, 'motivo', 'YA_NO_ESTA'); end if;
  if cardinality(p_si) > 0 then update public.nexo_aviso_envios set llego = true, en = now() where aviso_id = a.id and usuario_key = any(p_si) and llego is null; end if;
  if cardinality(p_no) > 0 then update public.nexo_aviso_envios set llego = false, en = now() where aviso_id = a.id and usuario_key = any(p_no) and llego is null; end if;
  if p_termino then delete from public.nexo_aviso_envios where aviso_id = a.id and llego is null; end if;
  select count(*) filter (where llego), count(*) filter (where llego = false) into v_si, v_no from public.nexo_aviso_envios where aviso_id = a.id;
  update public.nexo_avisos set llegaron = v_si, no_llegaron = v_no, terminado = case when p_termino then now() else terminado end where id = a.id;
  if p_termino then update public.nexo_actividad set dato = dato || jsonb_build_object('motivo', v_si || case when a.a_quien <> '' then ' (' || a.a_quien || ')' else '' end, 'cantidad', v_si) where id = a.actividad; end if;
  return jsonb_build_object('ok', true, 'llegaron', v_si, 'no', v_no);
end $f$;

-- Lo que se mandó en 90 días y, de uno, a quién le llegó cada texto. Quiénes cargaron después lo saca la PC de su archivo.
create or replace function public.nexo_avisos_v1(p_secret text, p_pc_codigo text, p_aviso bigint default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_id bigint := p_aviso;
begin
  if v_id is null then select id into v_id from public.nexo_avisos where pc_codigo = v_pc and llegaron > 0 order by creado desc limit 1; end if;
  return jsonb_build_object('ok', true, 'aviso', v_id,
    'avisos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'en', creado, 'operador', operador, 'a', a_quien, 'textos', textos, 'elegidos', elegidos, 'llegaron', llegaron, 'no', no_llegaron, 'terminado', terminado) order by creado desc)
        from (select * from public.nexo_avisos where pc_codigo = v_pc and creado > now() - interval '90 days' order by creado desc limit 40) q), '[]'::jsonb),
    'envios', coalesce((select jsonb_agg(jsonb_build_array(usuario_key, texto_id, floor(extract(epoch from en))::bigint, case when llego then 1 when llego = false then 0 end) order by en desc)
        from public.nexo_aviso_envios where aviso_id = v_id and pc_codigo = v_pc), '[]'::jsonb));
end $f$;

-- ── Unir usuarios de una misma persona ────────────────────────────────────────────────────────
-- Los que ya están unidos: lo que se unió en NEXO y lo que NODO marcó al validar un teléfono (identidad-sucesion.sql).
-- Un usuario viejo que después se volvió a validar solo no cuenta: ya no es "el viejo de otro".
-- Probándola a mano con un valor escrito va con ::text (la tabla nexo_unidos crea un tipo con este mismo nombre).
create or replace function public._nexo_unidos(p_pc text, p_u text default null)
returns table (viejo text, queda text, desde timestamptz, quien text, cerrado boolean, nexo_id bigint)
language sql stable security definer set search_path to 'public' as $f$
  with v as (
    select distinct on (lower(btrim(x.usuario))) lower(btrim(x.usuario)) viejo, lower(btrim(coalesce(nullif(x.reemplazado_por, ''), x.duplicado_de))) queda,
        x.reemplazado_at desde, x.reemplazado_operador quien, coalesce(x.reemplazado_por, '') <> '' cerrado
      from public.usuarios_portal_vinculos x
     where x.pc_codigo = p_pc and x.estado_vinculo = 'DUPLICADO' and btrim(coalesce(nullif(x.reemplazado_por, ''), x.duplicado_de, '')) <> ''
     order by lower(btrim(x.usuario)), x.reemplazado_at desc nulls last, x.id desc),
  n as (select * from public.nexo_unidos u where u.pc_codigo = p_pc and u.separado is null),
  j as (select coalesce(v.viejo, n.viejo) viejo, coalesce(v.queda, n.queda) queda, coalesce(n.creado, v.desde) desde, coalesce(n.operador, v.quien) quien, coalesce(v.cerrado, false) cerrado,
          case when v.queda is null or v.queda = n.queda then n.id end nexo_id from v full join n on n.viejo = v.viejo)
  select j.* from j
   where j.viejo <> j.queda and (p_u is null or j.viejo = p_u or j.queda = p_u)
     and not exists (select 1 from public.usuarios_portal_vinculos y where y.pc_codigo = p_pc and lower(btrim(y.usuario)) = j.viejo and coalesce(y.estado_vinculo, '') not in ('DUPLICADO', 'BLOQUEADO'))
$f$;

-- "faltan": los que alguien ya marcó como la misma persona (acá o en el cartel de Aprobar) y nadie unió.
create or replace function public.nexo_unidos_v1(p_secret text, p_pc_codigo text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v jsonb;
begin
  with u as materialized (select * from public._nexo_unidos(v_pc)),
  d as materialized (
    select distinct on (least(k.usuario_key, k.otro_usuario_key), greatest(k.usuario_key, k.otro_usuario_key)) k.usuario_key a, k.otro_usuario_key b, k.decision, k.creado, k.operador
      from public.cobro_decisiones k where k.pc_codigo = v_pc and k.decision in ('MISMA_PERSONA', 'OTRA_PERSONA') and k.usuario_key <> k.otro_usuario_key
     order by least(k.usuario_key, k.otro_usuario_key), greatest(k.usuario_key, k.otro_usuario_key), k.creado desc)
  select jsonb_build_object('ok', true,
    'unidos', coalesce((select jsonb_agg(jsonb_build_array(viejo, queda, floor(extract(epoch from desde))::bigint, quien, case when cerrado then 1 else 0 end, case when nexo_id is null then 0 else 1 end) order by desde desc nulls last, viejo) from u), '[]'::jsonb),
    'faltan', coalesce((select jsonb_agg(jsonb_build_array(q.a, q.b, floor(extract(epoch from q.creado))::bigint, q.operador) order by q.creado desc) from (
        select * from d where d.decision = 'MISMA_PERSONA' and coalesce((select queda from u where viejo = d.a), d.a) <> coalesce((select queda from u where viejo = d.b), d.b) order by d.creado desc limit 200) q), '[]'::jsonb)) into v;
  return v;
end $f$;

-- Unir: p_queda es el usuario que sigue; p_viejos, [{u, cerrar}]. Qué hace con cada viejo:
--   · queda como usuario viejo del otro (DUPLICADO + duplicado_de): siete funciones ya lo sacan de sus listas y la tarjeta de NODO dice quién es ahora;
--   · con "cerrar", además no entra más al Portal (reemplazado_por: responde REVISION sin nombrar al otro usuario);
--   · los dos comparten las 24 horas (MISMA_PERSONA), y en Recuperación queda descartado;
--   · si a uno ya se le escribió o no quiere mensajes, vale para el que queda: es la misma persona.
-- No mueve fichas ni le avisa nada al jugador. A los bloqueados no se los toca. Se guarda cómo estaba, para separarlos.
create or replace function public.nexo_unir_v1(p_secret text, p_pc_codigo text, p_operador text, p_queda text, p_viejos jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare
  v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_op text := left(btrim(coalesce(p_operador, '')), 80); v_q text := left(lower(btrim(coalesce(p_queda, ''))), 100);
  us text[]; todos text[]; x record; m public.nexo_jugadores; v_ahora text; v_antes jsonb; v_otras jsonb; v_jug jsonb; v_id bigint; v_k bigint; ks bigint[] := '{}'; ids bigint[] := '{}';
  v_cerr text[] := '{}'; v_bloq text[] := '{}'; v_noq boolean; v_filas int; i int; j int;
begin
  if v_op = '' then return jsonb_build_object('ok', false, 'motivo', 'FALTA_OPERADOR'); end if;
  if v_q = '' or jsonb_typeof(p_viejos) is distinct from 'array' then return jsonb_build_object('ok', false, 'motivo', 'SIN_DATOS'); end if;
  select array_agg(distinct z.u) into us from (select left(lower(btrim(coalesce(e->>'u', ''))), 100) u from jsonb_array_elements(p_viejos) e) z where z.u <> '' and z.u <> v_q;
  if coalesce(cardinality(us), 0) not between 1 and 14 then return jsonb_build_object('ok', false, 'motivo', 'SIN_DATOS'); end if;
  perform pg_advisory_xact_lock(hashtext('nexo_unir'), hashtext(v_pc));
  if exists (select 1 from public.usuarios_portal_vinculos where pc_codigo = v_pc and lower(btrim(usuario)) = v_q and estado_vinculo = 'BLOQUEADO') then
    return jsonb_build_object('ok', false, 'motivo', 'BLOQUEADO', 'usuario', v_q); end if;
  select u.queda into v_ahora from public._nexo_unidos(v_pc, v_q) u where u.viejo = v_q and not (u.queda = any(us));
  if v_ahora is not null then return jsonb_build_object('ok', false, 'motivo', 'ES_VIEJO', 'usuario', v_q, 'ahora', v_ahora); end if;
  if not exists (select 1 from public.usuarios_portal_vinculos where pc_codigo = v_pc and lower(btrim(usuario)) = v_q)
     and not exists (select 1 from public.historial_ops h where lower(btrim(h.usuario)) = v_q and h.pc_codigo = v_pc) then
    return jsonb_build_object('ok', false, 'motivo', 'NO_EXISTE', 'usuario', v_q); end if;

  -- Si antes el que queda era el viejo de uno de éstos, se da vuelta: vuelve a ser un usuario normal.
  update public.nexo_unidos set separado = now(), separado_por = v_op where pc_codigo = v_pc and viejo = v_q and separado is null;
  update public.usuarios_portal_vinculos set estado_vinculo = 'VINCULADO', duplicado_de = null, reemplazado_por = null, reemplazado_at = null, reemplazado_operador = null, reemplazado_motivo = null, updated_at = now()
   where pc_codigo = v_pc and lower(btrim(usuario)) = v_q and estado_vinculo = 'DUPLICADO' and lower(btrim(coalesce(nullif(reemplazado_por, ''), duplicado_de, ''))) = any(us);

  for x in select z.u, bool_or(z.c) cerrar from (select left(lower(btrim(coalesce(e->>'u', ''))), 100) u, coalesce((e->>'cerrar')::boolean, false) c from jsonb_array_elements(p_viejos) e) z where z.u = any(us) group by z.u order by z.u loop
    v_antes := jsonb_build_object(
      'vinculos', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'estado_vinculo', q.estado_vinculo, 'duplicado_de', q.duplicado_de, 'reemplazado_por', q.reemplazado_por, 'reemplazado_at', q.reemplazado_at,
          'reemplazado_operador', q.reemplazado_operador, 'reemplazado_motivo', q.reemplazado_motivo)) from public.usuarios_portal_vinculos q where q.pc_codigo = v_pc and lower(btrim(q.usuario)) = x.u), '[]'::jsonb),
      'contacto', (select to_jsonb(c) from public.reconexion_contactos c where c.pc_codigo = v_pc and c.usuario = x.u));
    if exists (select 1 from public.usuarios_portal_vinculos where pc_codigo = v_pc and lower(btrim(usuario)) = x.u and estado_vinculo = 'BLOQUEADO') then v_bloq := v_bloq || x.u; end if;
    if x.cerrar then
      insert into public.usuarios_portal_eventos (pc_codigo, usuario, evento, telefono_anterior, titular, nota, operador, origen, created_at)
      select v_pc, q.usuario, 'USUARIO_REEMPLAZADO', q.telefono_canon, q.titular, 'ahora es ' || v_q || ' · unido en NEXO', v_op, 'OPERADOR_PANEL', now() from public.usuarios_portal_vinculos q
       where q.pc_codigo = v_pc and lower(btrim(q.usuario)) = x.u and coalesce(q.estado_vinculo, '') <> 'BLOQUEADO' and coalesce(q.reemplazado_por, '') = '';
    end if;
    update public.usuarios_portal_vinculos q set estado_vinculo = 'DUPLICADO', duplicado_de = v_q, updated_at = now(),
        reemplazado_por = case when x.cerrar or coalesce(q.reemplazado_por, '') <> '' then v_q end, reemplazado_at = case when x.cerrar or coalesce(q.reemplazado_por, '') <> '' then now() end,
        reemplazado_operador = case when x.cerrar or coalesce(q.reemplazado_por, '') <> '' then v_op end, reemplazado_motivo = case when x.cerrar or coalesce(q.reemplazado_por, '') <> '' then 'UNIDO_EN_NEXO' end
     where q.pc_codigo = v_pc and lower(btrim(q.usuario)) = x.u and coalesce(q.estado_vinculo, '') <> 'BLOQUEADO';
    get diagnostics v_filas = row_count;
    if x.cerrar and v_filas > 0 then v_cerr := v_cerr || x.u; end if;
    insert into public.reconexion_contactos as t (pc_codigo, usuario, estado, canal, nota, operador, intentos, ultimo_intento_at, reabrir_at)
    values (v_pc, x.u, 'DESCARTADO', null, 'UNIFICADO CON ' || v_q, v_op, 0, now(), null)
    on conflict (pc_codigo, usuario) do update set estado = 'DESCARTADO', nota = excluded.nota, operador = excluded.operador, ultimo_intento_at = now(), reabrir_at = null, updated_at = now();
    update public.nexo_unidos set separado = now(), separado_por = v_op where pc_codigo = v_pc and viejo = x.u and separado is null;
    insert into public.nexo_unidos (pc_codigo, operador, queda, viejo, cerrado, antes) values (v_pc, v_op, v_q, x.u, x.cerrar and v_filas > 0, v_antes) returning id into v_k;
    ks := ks || v_k;
  end loop;

  select to_jsonb(k) into v_jug from public.nexo_jugadores k where k.pc_codigo = v_pc and k.usuario_key = v_q;
  select * into m from public.nexo_jugadores where pc_codigo = v_pc and usuario_key = any(us) and mensajes > 0 and ultimo_mensaje is not null order by ultimo_mensaje desc limit 1;
  v_noq := exists (select 1 from public.nexo_jugadores where pc_codigo = v_pc and usuario_key = any(us) and estado = 'NO_QUIERE');
  if v_noq or m.usuario_key is not null then
    insert into public.nexo_jugadores as t (pc_codigo, usuario_key, mensajes, ultimo_mensaje, vuelve, ultimo_operador, estado)
    values (v_pc, v_q, coalesce(m.mensajes, 0), m.ultimo_mensaje, m.vuelve, m.ultimo_operador, case when v_noq then 'NO_QUIERE' end)
    on conflict (pc_codigo, usuario_key) do update set estado = coalesce(excluded.estado, t.estado),
      mensajes = case when excluded.ultimo_mensaje > coalesce(t.ultimo_mensaje, '-infinity') then excluded.mensajes else t.mensajes end, vuelve = case when excluded.ultimo_mensaje > coalesce(t.ultimo_mensaje, '-infinity') then excluded.vuelve else t.vuelve end,
      ultimo_operador = case when excluded.ultimo_mensaje > coalesce(t.ultimo_mensaje, '-infinity') then excluded.ultimo_operador else t.ultimo_operador end, ultimo_mensaje = greatest(excluded.ultimo_mensaje, t.ultimo_mensaje);
  end if;

  -- La decisión vale entre todos los de la persona, también con los viejos que cada uno ya traía.
  select array_agg(distinct z) into todos from (select unnest(array[v_q] || us) z union select u.viejo from public._nexo_unidos(v_pc) u where u.queda = any(array[v_q] || us)) q;
  -- Vale lo último que se decidió: si alguien los había marcado como personas distintas, eso se guarda aparte y deja de contar.
  with b as (delete from public.cobro_decisiones k where k.pc_codigo = v_pc and k.decision = 'OTRA_PERSONA' and k.usuario_key = any(todos) and k.otro_usuario_key = any(todos) returning k.*)
  select jsonb_agg(to_jsonb(b)) into v_otras from b;
  for i in 1..cardinality(todos) - 1 loop for j in i + 1..cardinality(todos) loop
    continue when exists (select 1 from public.cobro_decisiones k where k.pc_codigo = v_pc and k.decision = 'MISMA_PERSONA' and ((k.usuario_key = todos[i] and k.otro_usuario_key = todos[j]) or (k.usuario_key = todos[j] and k.otro_usuario_key = todos[i])));
    insert into public.cobro_decisiones (pc_codigo, usuario_key, usuario, otro_usuario_key, tipo, decision, motivo, alerta, operador)
    values (v_pc, todos[i], todos[i], todos[j], 'TITULAR', 'MISMA_PERSONA', 'Unidos en NEXO', false, v_op) returning id into v_k;
    ids := ids || v_k;
  end loop; end loop;

  insert into public.nexo_actividad (pc_codigo, operador, accion, usuario_key, dato, antes)
  values (v_pc, v_op, 'UNIR', v_q, jsonb_build_object('motivo', array_to_string(us, ', '), 'usuarios', to_jsonb(todos), 'cerrados', to_jsonb(v_cerr)), jsonb_build_object('decisiones', to_jsonb(ids), 'otras', v_otras, 'jugador', v_jug)) returning id into v_id;
  update public.nexo_unidos set actividad = v_id where id = any(ks);
  return jsonb_build_object('ok', true, 'id', v_id, 'queda', v_q, 'viejos', to_jsonb(us), 'cerrados', to_jsonb(v_cerr), 'bloqueados', to_jsonb(v_bloq));
end $f$;

-- Separar. Con p_id deshace lo recién unido (quien lo hizo, 15 minutos) como si no hubiera pasado. Con p_usuario saca a un viejo
-- cuando sea: vuelve a estar como estaba y los dos quedan como personas distintas, así no se vuelve a preguntar.
create or replace function public.nexo_separar_v1(p_secret text, p_pc_codigo text, p_operador text, p_usuario text default null, p_id bigint default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare
  v_pc text := public._nexo_pc(p_secret, p_pc_codigo); v_op text := left(btrim(coalesce(p_operador, '')), 80); v_u text := lower(btrim(coalesce(p_usuario, ''))); a public.nexo_actividad; r public.nexo_unidos; v_n int := 0; v_queda text; v_id bigint;
begin
  if v_op = '' then return jsonb_build_object('ok', false, 'motivo', 'FALTA_OPERADOR'); end if;
  perform pg_advisory_xact_lock(hashtext('nexo_unir'), hashtext(v_pc));
  if p_id is not null then
    select * into a from public.nexo_actividad where id = p_id and pc_codigo = v_pc and accion = 'UNIR' and deshecho is null for update;
    if a.id is null or lower(a.operador) <> lower(v_op) or a.creado < now() - interval '15 minutes' then return jsonb_build_object('ok', false, 'motivo', 'NO_SE_PUEDE'); end if;
  elsif v_u = '' then return jsonb_build_object('ok', false, 'motivo', 'SIN_DATOS'); end if;
  for r in select * from public.nexo_unidos where pc_codigo = v_pc and separado is null and case when p_id is not null then actividad = p_id else viejo = v_u end for update loop
    -- Sólo lo que sigue como lo dejó la unión: si después alguien lo validó de nuevo en NODO, eso vale.
    update public.usuarios_portal_vinculos t set estado_vinculo = o.estado_vinculo, duplicado_de = o.duplicado_de, reemplazado_por = o.reemplazado_por, reemplazado_at = o.reemplazado_at,
        reemplazado_operador = o.reemplazado_operador, reemplazado_motivo = o.reemplazado_motivo, updated_at = now()
      from jsonb_to_recordset(r.antes->'vinculos') o(id bigint, estado_vinculo text, duplicado_de text, reemplazado_por text, reemplazado_at timestamptz, reemplazado_operador text, reemplazado_motivo text)
     where t.id = o.id and t.estado_vinculo = 'DUPLICADO' and lower(btrim(coalesce(t.duplicado_de, ''))) = r.queda;
    if jsonb_typeof(r.antes->'contacto') = 'object' then
      update public.reconexion_contactos t set estado = o.estado, canal = o.canal, nota = o.nota, operador = o.operador, intentos = o.intentos, ultimo_intento_at = o.ultimo_intento_at, reabrir_at = o.reabrir_at, updated_at = now()
        from jsonb_populate_record(null::public.reconexion_contactos, r.antes->'contacto') o where t.pc_codigo = v_pc and t.usuario = r.viejo and t.nota = 'UNIFICADO CON ' || r.queda;
    else delete from public.reconexion_contactos where pc_codigo = v_pc and usuario = r.viejo and nota = 'UNIFICADO CON ' || r.queda; end if;
    delete from public.cobro_decisiones k where k.pc_codigo = v_pc and k.decision = 'MISMA_PERSONA' and (k.usuario_key = r.viejo or k.otro_usuario_key = r.viejo)
      and k.id in (select z::bigint from public.nexo_actividad q cross join lateral jsonb_array_elements_text(q.antes->'decisiones') z where q.id = r.actividad);
    if r.cerrado then insert into public.usuarios_portal_eventos (pc_codigo, usuario, evento, nota, operador, origen, created_at)
      values (v_pc, r.viejo, 'IDENTIDAD_OTRA_PERSONA', 'separado de ' || r.queda || ' en NEXO', v_op, 'OPERADOR_PANEL', now()); end if;
    update public.nexo_unidos set separado = now(), separado_por = v_op where id = r.id;
    v_queda := r.queda; v_n := v_n + 1;
  end loop;
  if v_n = 0 then return jsonb_build_object('ok', false, 'motivo', 'YA_NO_ESTA'); end if;
  if p_id is not null then
    if jsonb_typeof(a.antes->'otras') = 'array' then insert into public.cobro_decisiones select * from jsonb_populate_recordset(null::public.cobro_decisiones, a.antes->'otras') on conflict (id) do nothing; end if;
    if not exists (select 1 from public.nexo_actividad b where b.id > a.id and b.pc_codigo = v_pc and b.usuario_key = a.usuario_key and b.deshecho is null and b.accion in ('MENSAJE', 'SIN_WSP', 'NO_QUIERE', 'HABILITAR')) then
      delete from public.nexo_jugadores where pc_codigo = v_pc and usuario_key = a.usuario_key;
      if jsonb_typeof(a.antes->'jugador') = 'object' then insert into public.nexo_jugadores select * from jsonb_populate_record(null::public.nexo_jugadores, a.antes->'jugador'); end if;
    end if;
    update public.nexo_actividad set deshecho = now() where id = a.id;
    return jsonb_build_object('ok', true, 'queda', v_queda, 'separados', v_n);
  end if;
  insert into public.cobro_decisiones (pc_codigo, usuario_key, usuario, otro_usuario_key, tipo, decision, motivo, alerta, operador) values (v_pc, v_u, v_u, v_queda, 'TITULAR', 'OTRA_PERSONA', 'Separados en NEXO', false, v_op);
  insert into public.nexo_actividad (pc_codigo, operador, accion, usuario_key, dato) values (v_pc, v_op, 'SEPARAR', v_u, jsonb_build_object('motivo', v_queda, 'usuarios', jsonb_build_array(v_queda, v_u))) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'queda', v_queda, 'separados', v_n);
end $f$;

-- Para el cartel de NODO: si este usuario es el viejo de otro, o si tiene usuarios viejos.
create or replace function public._nexo_unido_de(p_pc text, p_u text) returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select case when count(*) > 0 then jsonb_build_object('queda', max(queda) filter (where viejo = p_u), 'viejos', coalesce(jsonb_agg(viejo order by viejo) filter (where queda = p_u), '[]'::jsonb),
      'desde', max(desde), 'quien', max(quien), 'cerrado', coalesce(bool_or(cerrado) filter (where viejo = p_u), false)) end from public._nexo_unidos(p_pc, p_u)
$f$;

-- Igual que en nexo-apartado.sql, más 'unido'.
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
    'unido', case when v_u <> '' then public._nexo_unido_de(v_pc, v_u) end,
    'rechazadas', case when v_c is null and v_u <> '' then (
        select jsonb_agg(jsonb_build_object('id', r.id, 'en', r.updated_at, 'monto', r.monto, 'por', r.tomada_por_operador_nombre,
                 'motivo', left(btrim(coalesce(r.metadata->>'motivo', '')), 160)) order by r.updated_at desc)
        from (select s.id, s.updated_at, s.monto, s.tomada_por_operador_nombre, s.metadata
              from public.landing_solicitudes s
              where upper(coalesce(s.pc_codigo, '')) = v_pc and lower(btrim(s.usuario)) = v_u
                and s.created_at > now() - interval '24 hours' and s.tipo = 'CARGA' and s.estado = 'RECHAZADA'
              order by s.created_at desc limit 4) r) end);
end $f$;

-- Igual que en nexo-apartado.sql, más 'avisos': las últimas notificaciones que le llegaron de un envío a varios.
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
    'avisos', coalesce((select jsonb_agg(jsonb_build_object('en', q.en, 'operador', q.operador, 'texto', q.texto) order by q.en desc) from (
        select e.en, a.operador, (select t->>'texto' from jsonb_array_elements(a.textos) t where (t->>'id')::bigint = e.texto_id limit 1) texto
          from public.nexo_aviso_envios e join public.nexo_avisos a on a.id = e.aviso_id where e.pc_codigo = v_pc and e.usuario_key = v_u and e.llego order by e.en desc limit 5) q), '[]'::jsonb),
    'notas', coalesce((select jsonb_agg(x order by (x->>'en') desc) from (
        (select jsonb_build_object('id', id, 'en', creado, 'operador', operador, 'accion', accion, 'texto', coalesce(dato->>'texto', dato->>'motivo'), 'n', dato->'n') x
          from public.nexo_actividad where usuario_key = v_u and pc_codigo = v_pc and deshecho is null
            and accion in ('MENSAJE', 'NOTA', 'SIN_WSP', 'NO_QUIERE', 'HABILITAR', 'SALTO', 'REPORTE') order by creado desc limit 20)
        union all
        (select jsonb_build_object('en', ultimo_intento_at, 'operador', operador, 'accion', 'RECUPERACION', 'texto', nota) from public.reconexion_contactos c
          where c.pc_codigo = v_pc and c.usuario = v_u and c.ultimo_intento_at is not null and coalesce(c.nota, '') <> 'NEXO')) q), '[]'::jsonb));
end $f$;

-- ── permisos ──────────────────────────────────────────────────────────────────────────────────
do $$ declare r record; begin
  for r in select p.oid::regprocedure f, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('_nexo_textos', 'nexo_textos_v1', 'nexo_texto_guardar_v1', 'nexo_avisar_v1', 'nexo_avisar_fin_v1', 'nexo_avisos_v1', '_nexo_unidos', 'nexo_unidos_v1',
              'nexo_unir_v1', 'nexo_separar_v1', '_nexo_unido_de', 'nexo_cartel_v1', 'nexo_ficha_v1') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    if r.proname !~ '^_' then execute format('grant execute on function %s to anon, authenticated', r.f); end if;
  end loop;
end $$;
