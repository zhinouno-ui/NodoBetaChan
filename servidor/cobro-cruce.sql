-- Cruce de cuentas de cobro (Juan, 17/12/2026).
--
-- "El sistema no prioriza los CBU o alias, más sí el nombre": hasta hoy la misma persona en dos usuarios se
-- buscaba con ilike sobre las notas del historial (1,5 s y ~245 mil lecturas por consulta, dos por retiro),
-- con el nombre exacto y en orden. Esto guarda, por cada retiro pagado, la cuenta (alias/CBU/CVU) y el
-- titular ya normalizados, y contesta con índices:
--   · CUENTA    la cuenta de este retiro ya cobró en otro usuario (la cuenta manda: es la misma persona).
--   · TITULAR   el mismo titular (las mismas palabras, en cualquier orden) cobró en otro usuario a otra cuenta.
--   · PARECIDO  un titular casi igual (1 o 2 letras de diferencia) cobró en otro usuario.
--   · persona_24h  el último retiro de las últimas 24 h de la misma persona desde otro usuario.
-- Lo que el operador decide queda en cobro_decisiones y no se le vuelve a preguntar
-- (Juan: "que no se repitan instancias repetidas de lo mismo una vez después de haber sido revisado").
-- Reglas: un usuario por persona, sin excepciones; nunca bloqueo absoluto: se puede pagar igual con
-- motivo, y sin motivo queda como alerta máxima.
--
-- Medido el 17/12 sobre los retiros de 7 días (2.341): CUENTA 112 (85 usuarios), TITULAR 44,
-- PARECIDO ~16 usuarios. Vuelta atrás: cobro-cruce-vuelta-atras.sql.

-- ── Normalizadores (los mismos que usa jugadores-buscar-por-titular.sql) ──────────────────────
create or replace function public._nodo_tit_norm(t text) returns text
language sql immutable parallel safe as $$
  select nullif(btrim(regexp_replace(regexp_replace(
           translate(lower(coalesce(t, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'),
           '[^a-z0-9 ]+', ' ', 'g'), '\s+', ' ', 'g')), '')
$$;

-- Las palabras del titular ordenadas: "Pérez Juan" y "juan perez" dan la misma clave. Con una sola palabra no
-- hay clave (no alcanza para decir que es la misma persona).
create or replace function public._nodo_tit_clave(t text) returns text
language sql immutable parallel safe as $$
  select case when n like '% %' then (select string_agg(w, ' ' order by w) from unnest(string_to_array(n, ' ')) w) end
  from (select public._nodo_tit_norm(t) as n) x
$$;

-- La cuenta como la guarda NODO al comparar (igual que _bl24Destino del panel): letras, números y puntos.
create or replace function public._nodo_cuenta_norm(t text) returns text
language sql immutable parallel safe as $$
  select case when length(x) > 5 then x end
  from (select regexp_replace(lower(coalesce(t, '')), '[^a-z0-9.]', '', 'g') as x) y
$$;

-- "#502169 · Titular: Nombre Apellido · Alias: algo.mp · CBU/CVU: 000… · ARS 5,000.06"
create or replace function public._nodo_cobro_cuentas(n text) returns text[]
language sql immutable parallel safe as $$
  select array_agg(distinct c)
  from (select public._nodo_cuenta_norm(m[1]) as c
          from regexp_matches(coalesce(n, ''), '(?:alias|cbu|cvu|destino)\s*:\s*([^·|\s]+)', 'gi') m) z
  where c is not null
$$;

create or replace function public._nodo_cobro_titular(n text) returns text
language sql immutable parallel safe as $$
  select nullif(btrim(substring(coalesce(n, '') from '(?i)titular:\s*([^·|\n]+)')), '')
$$;

-- ── Lo que se pagó ────────────────────────────────────────────────────────────────────────────
create table if not exists public.cobro_usos (
  historial_id bigint primary key,
  creado       timestamptz not null,
  pc_codigo    text,
  usuario      text not null,
  usuario_key  text not null,
  cuentas      text[],
  titular      text,
  tit_clave    text,
  monto        numeric,
  billetera    text,
  -- Los tramos de un retiro partido y los sacados de la blacklist no cuentan para las 24 h.
  cuenta_24h   boolean not null default true
);
create index if not exists cobro_usos_cuentas on public.cobro_usos using gin (cuentas);
create index if not exists cobro_usos_tit on public.cobro_usos (tit_clave);
create index if not exists cobro_usos_tit_trgm on public.cobro_usos using gin (tit_clave extensions.gin_trgm_ops);
create index if not exists cobro_usos_usuario on public.cobro_usos (usuario_key, creado desc);
create index if not exists cobro_usos_creado on public.cobro_usos (creado desc);
alter table public.cobro_usos enable row level security;
revoke all on public.cobro_usos from anon, authenticated;

-- ── Lo que decidió el operador ────────────────────────────────────────────────────────────────
create table if not exists public.cobro_decisiones (
  id               bigserial primary key,
  creado           timestamptz not null default now(),
  pc_codigo        text,
  usuario_key      text not null,
  usuario          text,
  otro_usuario_key text,
  tipo             text,            -- CUENTA | TITULAR | PARECIDO | 24H (pagó igual en el aviso de 24 h)
  cuenta           text,
  decision         text not null check (decision in
                     ('PAGADO_CON_MOTIVO','PAGADO_SIN_MOTIVO','RECHAZADO','OTRA_PERSONA','MISMA_PERSONA')),
  motivo           text,
  alerta           boolean not null default false,
  operador         text,
  solicitud_id     bigint,
  monto            numeric
);
create index if not exists cobro_decisiones_par on public.cobro_decisiones (usuario_key, otro_usuario_key, creado desc);
create index if not exists cobro_decisiones_otro on public.cobro_decisiones (otro_usuario_key, usuario_key);
create index if not exists cobro_decisiones_alerta on public.cobro_decisiones (creado desc) where alerta;
alter table public.cobro_decisiones enable row level security;
revoke all on public.cobro_decisiones from anon, authenticated;

-- ── Mantener cobro_usos al día ────────────────────────────────────────────────────────────────
create or replace function public._nodo_cobro_uso() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.tipo = 'RETIRO' and new.estado in ('OK','PAGADA') and coalesce(btrim(new.usuario), '') <> '' then
      insert into public.cobro_usos as c (historial_id, creado, pc_codigo, usuario, usuario_key, cuentas, titular,
                                          tit_clave, monto, billetera, cuenta_24h)
      values (new.id, new.created_at, new.pc_codigo, btrim(new.usuario), lower(btrim(new.usuario)),
              public._nodo_cobro_cuentas(new.notas), public._nodo_cobro_titular(new.notas),
              public._nodo_tit_clave(public._nodo_cobro_titular(new.notas)), new.monto, new.billetera_nombre,
              coalesce(new.notas, '') !~* '(PARCIAL|\[BL_EXCLUIDO\])')
      on conflict (historial_id) do update set
        usuario = excluded.usuario, usuario_key = excluded.usuario_key, cuentas = excluded.cuentas,
        titular = excluded.titular, tit_clave = excluded.tit_clave, monto = excluded.monto,
        billetera = excluded.billetera, cuenta_24h = excluded.cuenta_24h, pc_codigo = excluded.pc_codigo;
    elsif tg_op = 'UPDATE' then
      delete from public.cobro_usos where historial_id = new.id;
    end if;
  exception when others then
    -- Nunca frena el registro de una operación.
    null;
  end;
  return null;
end $$;

drop trigger if exists trg_cobro_uso on public.historial_ops;
create trigger trg_cobro_uso after insert or update of notas, estado, tipo, usuario on public.historial_ops
for each row when (new.tipo = 'RETIRO') execute function public._nodo_cobro_uso();

-- Relleno con lo que ya hay (43 mil retiros desde junio; unos segundos).
insert into public.cobro_usos (historial_id, creado, pc_codigo, usuario, usuario_key, cuentas, titular, tit_clave,
                               monto, billetera, cuenta_24h)
select h.id, h.created_at, h.pc_codigo, btrim(h.usuario), lower(btrim(h.usuario)),
       public._nodo_cobro_cuentas(h.notas), t.tit, public._nodo_tit_clave(t.tit), h.monto, h.billetera_nombre,
       coalesce(h.notas, '') !~* '(PARCIAL|\[BL_EXCLUIDO\])'
from public.historial_ops h
cross join lateral (select public._nodo_cobro_titular(h.notas) as tit) t
where h.tipo = 'RETIRO' and h.estado in ('OK','PAGADA') and coalesce(btrim(h.usuario), '') <> ''
on conflict (historial_id) do nothing;
analyze public.cobro_usos;

-- ── La consulta del retiro ────────────────────────────────────────────────────────────────────
-- p_cuentas: el alias y el CBU/CVU de este retiro (sin el nombre de la billetera). p_titular: a nombre de quién.
create or replace function public.nodo_cobro_cruce_v1(p_secret text, p_pc_codigo text, p_usuario text,
                                                      p_cuentas text[], p_titular text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uk      text := lower(btrim(coalesce(p_usuario, '')));
  v_cuentas text[];
  v_clave   text := public._nodo_tit_clave(p_titular);
  v_mis_cuentas text[];
  v_mis_claves  text[];
  v_conocida jsonb;
  v_casos    jsonb;
  v_24h      jsonb;
begin
  if not public._panel_data_auth(p_secret) then raise exception 'no-auth'; end if;
  if v_uk = '' then return jsonb_build_object('ok', false, 'motivo', 'SIN_USUARIO'); end if;
  perform set_config('pg_trgm.similarity_threshold', '0.5', true);

  select coalesce(array_agg(distinct c), '{}') into v_cuentas
  from unnest(coalesce(p_cuentas, '{}'::text[])) x(c0)
  cross join lateral (select public._nodo_cuenta_norm(x.c0) as c) y
  where y.c is not null;

  -- ¿Este usuario ya cobró antes en esta cuenta?
  select jsonb_build_object('veces', count(*), 'ultima', max(creado)) into v_conocida
  from public.cobro_usos where usuario_key = v_uk and cardinality(v_cuentas) > 0 and cuentas && v_cuentas;

  -- Para las 24 h por persona: las cuentas y titulares de sus últimos 15 retiros, más los de este.
  select coalesce(array_agg(distinct c) filter (where c is not null), '{}'), coalesce(array_agg(distinct r.tit_clave) filter (where r.tit_clave is not null), '{}')
    into v_mis_cuentas, v_mis_claves
  from (select cuentas, tit_clave from public.cobro_usos where usuario_key = v_uk order by creado desc limit 15) r
  left join lateral unnest(r.cuentas) c on true;
  v_mis_cuentas := v_mis_cuentas || v_cuentas;
  if v_clave is not null then v_mis_claves := array_append(v_mis_claves, v_clave); end if;

  with cta as (
    select u.usuario_key as ouk, 'CUENTA'::text as tipo, 1 as orden
    from public.cobro_usos u
    where cardinality(v_cuentas) > 0 and u.cuentas && v_cuentas and u.usuario_key <> v_uk
    group by u.usuario_key
  ), tit as (
    select u.usuario_key as ouk, 'TITULAR'::text as tipo, 2 as orden
    from public.cobro_usos u
    where v_clave is not null and u.tit_clave = v_clave and u.usuario_key <> v_uk
      and not exists (select 1 from cta where cta.ouk = u.usuario_key)
    group by u.usuario_key
  ), par as (
    select u.usuario_key as ouk, 'PARECIDO'::text as tipo, 3 as orden
    from public.cobro_usos u
    where v_clave is not null and length(v_clave) >= 10 and u.tit_clave % v_clave and u.tit_clave <> v_clave
      and u.usuario_key <> v_uk
      and array_length(string_to_array(u.tit_clave, ' '), 1) = array_length(string_to_array(v_clave, ' '), 1)
      and public.levenshtein(u.tit_clave, v_clave) <= 2
      and not exists (select 1 from cta where cta.ouk = u.usuario_key)
      and not exists (select 1 from tit where tit.ouk = u.usuario_key)
    group by u.usuario_key
  ), todos as (
    select * from cta union all select * from tit union all select * from par
  ), lim as (
    select * from todos order by orden, ouk limit 12
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'tipo', l.tipo, 'otro', d.usuario, 'oficina', d.pc_codigo, 'veces', d.veces, 'ultima', d.ultima,
           'titular', d.titular, 'billetera', d.billetera, 'cuenta', d.cuenta,
           'revisado', (select jsonb_build_object('decision', k.decision, 'motivo', k.motivo, 'operador', k.operador,
                                                  'creado', k.creado, 'alerta', k.alerta)
                          from public.cobro_decisiones k
                         where coalesce(k.tipo, '') <> '24H'
                           and ((k.usuario_key = v_uk and k.otro_usuario_key = l.ouk)
                            or (k.decision = 'OTRA_PERSONA' and k.usuario_key = l.ouk and k.otro_usuario_key = v_uk))
                         order by k.creado desc limit 1))
         order by l.orden, d.ultima desc), '[]'::jsonb)
    into v_casos
  from lim l
  cross join lateral (
    select (array_agg(u.usuario order by u.creado desc))[1] as usuario,
           (array_agg(u.pc_codigo order by u.creado desc))[1] as pc_codigo,
           count(*) as veces, max(u.creado) as ultima,
           (array_agg(u.titular order by u.creado desc) filter (where u.titular is not null))[1] as titular,
           (array_agg(u.billetera order by u.creado desc) filter (where u.billetera is not null))[1] as billetera,
           (array_agg(u.cuentas[1] order by u.creado desc) filter (where u.cuentas is not null))[1] as cuenta
    from public.cobro_usos u where u.usuario_key = l.ouk
  ) d;

  -- La misma persona cobró en las últimas 24 h desde otro usuario: por cuenta, por titular o porque un operador
  -- ya dijo que es la misma persona. "Es otra persona" sólo descarta los cruces por nombre: la cuenta manda.
  select jsonb_build_object('otro', u.usuario, 'oficina', u.pc_codigo, 'creado', u.creado, 'monto', u.monto,
           'billetera', u.billetera, 'historial_id', u.historial_id, 'titular', u.titular, 'cuenta', u.cuentas[1],
           'por', case when u.cuentas && v_mis_cuentas then 'CUENTA'
                       when u.tit_clave = any(v_mis_claves) then 'TITULAR' else 'DECISION' end)
    into v_24h
  from public.cobro_usos u
  where u.creado > now() - interval '24 hours' and u.cuenta_24h and u.usuario_key <> v_uk
    and (
      (cardinality(v_mis_cuentas) > 0 and u.cuentas && v_mis_cuentas)
      or (
        (u.tit_clave = any(v_mis_claves)
         or exists (select 1 from public.cobro_decisiones k where k.decision = 'MISMA_PERSONA'
                      and ((k.usuario_key = v_uk and k.otro_usuario_key = u.usuario_key)
                        or (k.usuario_key = u.usuario_key and k.otro_usuario_key = v_uk))))
        and not exists (select 1 from public.cobro_decisiones k where k.decision = 'OTRA_PERSONA'
                      and ((k.usuario_key = v_uk and k.otro_usuario_key = u.usuario_key)
                        or (k.usuario_key = u.usuario_key and k.otro_usuario_key = v_uk)))
      )
    )
  order by u.creado desc limit 1;

  return jsonb_build_object('ok', true, 'contract', 'nodo.cobro.v1',
    'cuenta_conocida', coalesce((v_conocida->>'veces')::int, 0) > 0,
    'cuenta_veces', coalesce((v_conocida->>'veces')::int, 0), 'cuenta_ultima', v_conocida->'ultima',
    'casos', v_casos, 'persona_24h', v_24h);
end $$;

-- ── Anotar lo que decidió el operador ─────────────────────────────────────────────────────────
-- p_casos: [{tipo, otro, cuenta}]. p_decision: PAGADO | RECHAZADO | OTRA_PERSONA | MISMA_PERSONA.
-- PAGADO sin motivo queda como PAGADO_SIN_MOTIVO con alerta (Juan: "alerta máxima").
create or replace function public.nodo_cobro_decidir_v1(p_secret text, p_pc_codigo text, p_usuario text, p_casos jsonb,
                                                        p_decision text, p_motivo text, p_operador text,
                                                        p_solicitud_id bigint, p_monto numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uk text := lower(btrim(coalesce(p_usuario, '')));
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_dec text;
  v_alerta boolean := false;
  v_n int := 0;
  c jsonb;
begin
  if not public._panel_data_auth(p_secret) then raise exception 'no-auth'; end if;
  if v_uk = '' or jsonb_typeof(p_casos) <> 'array' or jsonb_array_length(p_casos) = 0 then
    return jsonb_build_object('ok', false, 'motivo', 'SIN_DATOS');
  end if;
  v_dec := upper(coalesce(p_decision, ''));
  if v_dec = 'PAGADO' then
    if v_motivo is null then v_dec := 'PAGADO_SIN_MOTIVO'; v_alerta := true; else v_dec := 'PAGADO_CON_MOTIVO'; end if;
  end if;
  if v_dec not in ('PAGADO_CON_MOTIVO','PAGADO_SIN_MOTIVO','RECHAZADO','OTRA_PERSONA','MISMA_PERSONA') then
    return jsonb_build_object('ok', false, 'motivo', 'DECISION_INVALIDA');
  end if;
  for c in select * from jsonb_array_elements(p_casos) loop
    if coalesce(btrim(c->>'otro'), '') = '' then continue; end if;
    insert into public.cobro_decisiones (pc_codigo, usuario_key, usuario, otro_usuario_key, tipo, cuenta, decision, motivo,
                                         alerta, operador, solicitud_id, monto)
    values (left(p_pc_codigo, 40), v_uk, left(btrim(p_usuario), 100), lower(btrim(c->>'otro')), left(c->>'tipo', 20),
            left(c->>'cuenta', 120), v_dec, left(v_motivo, 500), v_alerta, left(p_operador, 100), p_solicitud_id, p_monto);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'decision', v_dec, 'alerta', v_alerta, 'anotados', v_n);
end $$;

-- ── Lo que se sabe de un usuario (para Jugadores) ─────────────────────────────────────────────
-- Sus cuentas de cobro, quiénes más cobraron en ellas o a nombre de sus titulares, y lo que se decidió.
create or replace function public.nodo_cobro_usuario_v1(p_secret text, p_usuario text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uk text := lower(btrim(coalesce(p_usuario, '')));
  v_cuentas jsonb; v_otros jsonb; v_dec jsonb;
begin
  if not public._panel_data_auth(p_secret) then raise exception 'no-auth'; end if;
  if v_uk = '' then return jsonb_build_object('ok', false); end if;

  select coalesce(jsonb_agg(jsonb_build_object('cuenta', x.c, 'veces', x.veces, 'ultima', x.ultima, 'titular', x.titular,
                                               'billetera', x.billetera) order by x.ultima desc), '[]'::jsonb)
    into v_cuentas
  from (select c, count(*) veces, max(u.creado) ultima,
               (array_agg(u.titular order by u.creado desc) filter (where u.titular is not null))[1] titular,
               (array_agg(u.billetera order by u.creado desc) filter (where u.billetera is not null))[1] billetera
          from public.cobro_usos u cross join lateral unnest(u.cuentas) c
         where u.usuario_key = v_uk group by c order by max(u.creado) desc limit 20) x;

  with mias as (select distinct c from public.cobro_usos u cross join lateral unnest(u.cuentas) c where u.usuario_key = v_uk),
       claves as (select distinct tit_clave from public.cobro_usos where usuario_key = v_uk and tit_clave is not null),
       otros as (
         select u.usuario_key ouk, bool_or(u.cuentas && (select coalesce(array_agg(c), '{}') from mias)) por_cuenta,
                count(*) veces, max(u.creado) ultima,
                (array_agg(u.usuario order by u.creado desc))[1] usuario,
                (array_agg(u.pc_codigo order by u.creado desc))[1] oficina
           from public.cobro_usos u
          where u.usuario_key <> v_uk
            and (u.cuentas && (select coalesce(array_agg(c), '{}') from mias)
                 or u.tit_clave in (select tit_clave from claves))
          group by u.usuario_key order by max(u.creado) desc limit 30)
  select coalesce(jsonb_agg(jsonb_build_object('otro', o.usuario, 'oficina', o.oficina, 'por', case when o.por_cuenta then 'CUENTA' else 'TITULAR' end,
                                               'veces', o.veces, 'ultima', o.ultima)), '[]'::jsonb)
    into v_otros from otros o;

  select coalesce(jsonb_agg(jsonb_build_object('otro', k.otro_usuario_key, 'tipo', k.tipo, 'decision', k.decision,
                                               'motivo', k.motivo, 'alerta', k.alerta, 'operador', k.operador,
                                               'creado', k.creado) order by k.creado desc), '[]'::jsonb)
    into v_dec
  from (select * from public.cobro_decisiones where usuario_key = v_uk or otro_usuario_key = v_uk
         order by creado desc limit 30) k;

  return jsonb_build_object('ok', true, 'contract', 'nodo.cobro.v1', 'cuentas', v_cuentas, 'otros', v_otros, 'decisiones', v_dec);
end $$;

revoke all on function public.nodo_cobro_cruce_v1(text, text, text, text[], text) from public;
revoke all on function public.nodo_cobro_decidir_v1(text, text, text, jsonb, text, text, text, bigint, numeric) from public;
revoke all on function public.nodo_cobro_usuario_v1(text, text) from public;
grant execute on function public.nodo_cobro_cruce_v1(text, text, text, text[], text) to anon, authenticated;
grant execute on function public.nodo_cobro_decidir_v1(text, text, text, jsonb, text, text, text, bigint, numeric) to anon, authenticated;
grant execute on function public.nodo_cobro_usuario_v1(text, text) to anon, authenticated;
