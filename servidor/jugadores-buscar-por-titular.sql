-- Jugadores: buscar por el nombre del titular (Juan, 16/12: "tampoco se puede buscar usuarios por nombre de
-- titular en el apartado de usuarios").
--
-- Por qué no andaba: el buscador (panel_crm_vinculos_listar) miraba sólo usuarios_portal_vinculos.titular, y
-- ningún alta de los últimos 60 días trae titular (en P4, 5.563 de 14.333). El nombre de quien carga y cobra
-- está en las notas del historial ("#502169 · Titular: Nombre Apellido · Alias: …"), en el 98 % de las cargas
-- y el 93 % de los retiros. Además comparaba el texto entero: "perez juan" no encontraba a "Juan Pérez".
--
-- Qué hace:
--   1. usuarios_titulares_vistos: un renglón por oficina + usuario + titular, armado una vez con todo el
--      historial y mantenido por un disparador al guardar cada carga o retiro. Sin acceso público (RLS sin
--      políticas): sólo la lee el buscador, que pide la clave de la oficina.
--   2. El buscador compara sin tildes y con las palabras en cualquier orden, contra el titular del vínculo y
--      contra los titulares vistos. Si el jugador no tiene vínculo en la oficina igual aparece (sin teléfono).
--
-- Vuelta atrás: servidor/jugadores-buscar-por-titular-vuelta-atras.sql

-- Nombre comparable: minúsculas, sin tildes, sólo letras, números y un espacio entre palabras.
create or replace function public._nodo_tit_norm(t text) returns text
language sql immutable parallel safe as $$
  select nullif(btrim(regexp_replace(regexp_replace(
           translate(lower(coalesce(t, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc'),
           '[^a-z0-9 ]+', ' ', 'g'), '\s+', ' ', 'g')), '')
$$;

create table if not exists public.usuarios_titulares_vistos (
  pc_codigo   text not null,                 -- en mayúscula, como lo guarda el historial (P4, PC4, SANCHEZ…)
  usuario_key text not null,                 -- lower(btrim(usuario))
  usuario     text not null,
  titular     text not null,
  tit_norm    text not null,
  primera     timestamptz not null default now(),
  ultima      timestamptz not null default now(),
  veces       integer not null default 1,
  primary key (pc_codigo, usuario_key, tit_norm)
);
alter table public.usuarios_titulares_vistos enable row level security;
revoke all on public.usuarios_titulares_vistos from anon, authenticated;
create index if not exists idx_utv_tit_trgm on public.usuarios_titulares_vistos using gin (tit_norm extensions.gin_trgm_ops);
create index if not exists idx_utv_usuario on public.usuarios_titulares_vistos (usuario_key);

-- Todo el historial, una vez.
insert into public.usuarios_titulares_vistos as t (pc_codigo, usuario_key, usuario, titular, tit_norm, primera, ultima, veces)
select s.pc, lower(s.u), max(s.u), max(s.tit), n.norm, min(s.created_at), max(s.created_at), count(*)
from (
  select upper(btrim(h.pc_codigo)) as pc, btrim(h.usuario) as u,
         left(btrim(substring(h.notas from '(?i)titular:\s*([^·|\n]+)')), 120) as tit, h.created_at
  from public.historial_ops h
  where h.tipo in ('CARGA', 'RETIRO') and h.notas ~* 'titular:'
) s
cross join lateral (select public._nodo_tit_norm(s.tit) as norm) n
where n.norm is not null and length(n.norm) >= 3 and coalesce(s.u, '') <> '' and coalesce(s.pc, '') <> ''
group by s.pc, lower(s.u), n.norm
on conflict (pc_codigo, usuario_key, tit_norm) do nothing;

-- Y de acá en adelante, al guardar cada carga o retiro. Nunca frena el guardado: si algo falla, se saltea.
create or replace function public._nodo_titular_visto() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  v_tit text; v_norm text; v_u text; v_pc text; v_t timestamptz;
begin
  begin
    v_tit  := left(btrim(substring(new.notas from '(?i)titular:\s*([^·|\n]+)')), 120);
    v_norm := public._nodo_tit_norm(v_tit);
    v_u    := btrim(coalesce(new.usuario, ''));
    v_pc   := upper(btrim(coalesce(new.pc_codigo, '')));
    v_t    := coalesce(new.created_at, now());
    if v_norm is null or length(v_norm) < 3 or v_u = '' or v_pc = '' then return null; end if;
    if tg_op = 'INSERT' then
      insert into public.usuarios_titulares_vistos as t (pc_codigo, usuario_key, usuario, titular, tit_norm, primera, ultima, veces)
      values (v_pc, lower(v_u), v_u, v_tit, v_norm, v_t, v_t, 1)
      on conflict (pc_codigo, usuario_key, tit_norm) do update
        set ultima = greatest(t.ultima, excluded.ultima), veces = t.veces + 1, titular = excluded.titular;
    else
      insert into public.usuarios_titulares_vistos (pc_codigo, usuario_key, usuario, titular, tit_norm, primera, ultima, veces)
      values (v_pc, lower(v_u), v_u, v_tit, v_norm, v_t, v_t, 1)
      on conflict (pc_codigo, usuario_key, tit_norm) do nothing;
    end if;
  exception when others then
    null;
  end;
  return null;
end $$;

drop trigger if exists trg_titular_visto on public.historial_ops;
create trigger trg_titular_visto
  after insert or update of notas on public.historial_ops
  for each row
  when (new.tipo in ('CARGA', 'RETIRO') and new.notas is not null)
  execute function public._nodo_titular_visto();

-- El buscador de Jugadores. Misma firma y mismas columnas que antes: la pantalla no cambia.
create or replace function public.panel_crm_vinculos_listar(p_pc_codigos text[], p_q text default null::text, p_limit integer default 10, p_offset integer default 0, p_secret text default null::text)
 returns table(usuario text, telefono text, titular text, estado_vinculo text, app_instalada boolean, pc_codigo text, created_at timestamp with time zone, motivo text, total bigint)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_lim int := least(greatest(coalesce(p_limit, 10), 1), 200);
  v_off int := greatest(coalesce(p_offset, 0), 0);
  v_q   text := nullif(btrim(coalesce(p_q, '')), '');
  v_qd  text := nullif(regexp_replace(coalesce(p_q, ''), '\D', '', 'g'), '');
  -- Titular sin tildes y con las palabras en cualquier orden: "perez juan" encuentra a "Juan Pérez".
  v_qn  text := public._nodo_tit_norm(p_q);
  -- Alias, CBU o CVU escrito entero (Juan, 17/12: "si busco un alias o CBU lo debería poder filtrar").
  -- La tabla cobro_usos y _nodo_cuenta_norm vienen de cobro-cruce.sql.
  v_qc  text := public._nodo_cuenta_norm(p_q);
  v_pat text[];
  v_larga text;
  v_pcs text[];
begin
  if not public._panel_crm_auth('panel_crm_vinculos_listar', p_secret) then
    raise exception 'NO_AUTORIZADO';
  end if;
  if p_pc_codigos is not null and array_length(p_pc_codigos, 1) is not null then
    select array_agg(upper(btrim(x))) into v_pcs from unnest(p_pc_codigos) x;
  end if;
  if v_qn is not null and v_qn ~ '[a-z]' then
    select array_agg('%' || w || '%'), (array_agg(w order by length(w) desc))[1]
      into v_pat, v_larga
      from unnest(string_to_array(v_qn, ' ')) w
     where w <> '';
  end if;

  if v_q is not null then
    return query
    with tits as (
      -- Con qué titular cargó o cobró cada jugador de la oficina (sale de las notas del historial).
      select t.usuario_key, max(t.usuario) as usuario, max(t.pc_codigo) as pc_codigo,
             (array_agg(t.titular order by t.ultima desc))[1] as titular, max(t.ultima) as ultima
      from public.usuarios_titulares_vistos t
      where v_pat is not null and length(coalesce(v_larga, '')) >= 3
        and (v_pcs is null or t.pc_codigo = any (v_pcs))
        and t.tit_norm like '%' || v_larga || '%'
        and t.tit_norm like all (v_pat)
      group by t.usuario_key
      order by max(t.ultima) desc
      limit 500
    ), ctas as (
      -- Quién cobró retiros en esa cuenta.
      select u.usuario_key, (array_agg(u.usuario order by u.creado desc))[1] as usuario,
             (array_agg(u.pc_codigo order by u.creado desc))[1] as pc_codigo,
             (array_agg(u.titular order by u.creado desc) filter (where u.titular is not null))[1] as titular,
             max(u.creado) as ultima
      from public.cobro_usos u
      where v_qc is not null and u.cuentas @> array[v_qc]
        and (v_pcs is null or upper(coalesce(u.pc_codigo, '')) = any (v_pcs))
      group by u.usuario_key
      limit 200
    ), vin as (
      select v.usuario, v.telefono_raw, v.telefono_canon, v.titular, v.estado_vinculo,
             v.app_instalada, v.pc_codigo, v.created_at, v.id, coalesce(cc.titular, tt.titular) as tit_visto,
             (v_pat is not null and v.titular is not null and public._nodo_tit_norm(v.titular) like all (v_pat)) as tit_propio,
             case
               when lower(v.usuario) = lower(v_q) then 'exacto'
               when lower(v.usuario) like '%' || lower(v_q) || '%' then 'usuario'
               when v_qd is not null and length(v_qd) >= 6
                    and right(regexp_replace(coalesce(v.telefono_canon, v.telefono_raw, ''), '\D', '', 'g'), 10)
                        = right(v_qd, 10) then 'telefono'
               when cc.usuario_key is not null then 'cuenta'
               when v_pat is not null and v.titular is not null and public._nodo_tit_norm(v.titular) like all (v_pat) then 'titular'
               when tt.usuario_key is not null then 'titular'
               else 'otro'
             end as motivo
      from public.usuarios_portal_vinculos v
      left join tits tt on tt.usuario_key = lower(btrim(v.usuario))
      left join ctas cc on cc.usuario_key = lower(btrim(v.usuario))
      where coalesce(btrim(v.usuario), '') <> ''
        and ( v_pcs is null or upper(coalesce(v.pc_codigo, '')) = any (v_pcs) )
        and ( lower(v.usuario) like '%' || lower(v_q) || '%'
              or tt.usuario_key is not null
              or cc.usuario_key is not null
              or (v_pat is not null and v.titular is not null and public._nodo_tit_norm(v.titular) like all (v_pat))
              or ( v_qd is not null and length(v_qd) >= 6
                   and right(regexp_replace(coalesce(v.telefono_canon, v.telefono_raw, ''), '\D', '', 'g'), 10)
                       = right(v_qd, 10) ) )
    ), todo as (
      select vi.usuario,
             coalesce(nullif(btrim(vi.telefono_canon), ''), nullif(btrim(vi.telefono_raw), '')) as tel,
             -- Si entró por un titular del historial, se muestra ese (es lo que coincidió).
             case when (vi.motivo = 'cuenta' or (vi.motivo = 'titular' and not vi.tit_propio)) and vi.tit_visto is not null
                  then vi.tit_visto else vi.titular end as tit,
             vi.estado_vinculo, vi.app_instalada, vi.pc_codigo, vi.created_at, vi.motivo,
             case vi.motivo when 'exacto' then 0 when 'usuario' then 1 when 'telefono' then 2 when 'cuenta' then 2
                            when 'titular' then 3 else 4 end as rango,
             vi.id as orden_id, null::timestamptz as fecha
      from vin vi
      union all
      -- Jugadores que operan en la oficina pero no tienen vínculo del Portal en ella.
      select tt.usuario, null::text, tt.titular, null::text, false, tt.pc_codigo, null::timestamptz,
             'titular'::text, 3, null::bigint, tt.ultima
      from tits tt
      where not exists (select 1 from public.usuarios_portal_vinculos v2
                        where lower(btrim(v2.usuario)) = tt.usuario_key
                          and (v_pcs is null or upper(coalesce(v2.pc_codigo, '')) = any (v_pcs)))
        and not exists (select 1 from ctas c2 where c2.usuario_key = tt.usuario_key)
      union all
      select cc.usuario, null::text, cc.titular, null::text, false, cc.pc_codigo, null::timestamptz,
             'cuenta'::text, 2, null::bigint, cc.ultima
      from ctas cc
      where not exists (select 1 from public.usuarios_portal_vinculos v2
                        where lower(btrim(v2.usuario)) = cc.usuario_key
                          and (v_pcs is null or upper(coalesce(v2.pc_codigo, '')) = any (v_pcs)))
    )
    select d.usuario, d.tel, d.tit, d.estado_vinculo, d.app_instalada, d.pc_codigo, d.created_at,
           d.motivo, (select count(*) from todo)
    from todo d
    order by d.rango, d.orden_id desc nulls last, d.fecha desc nulls last
    limit v_lim offset v_off;

  else
    return query
    with oficina as (
      select v.* from public.usuarios_portal_vinculos v
      where coalesce(btrim(v.usuario), '') <> ''
        and ( p_pc_codigos is null or array_length(p_pc_codigos, 1) is null
              or upper(coalesce(v.pc_codigo, '')) = any (select upper(x) from unnest(p_pc_codigos) x) )
    ), esperando as (
      select distinct lower(btrim(s.usuario)) u
      from public.landing_solicitudes s
      where upper(s.estado) in ('PENDIENTE', 'EN_REVISION', 'EN_PROCESO')
        -- Solo lo que de verdad hay que atender: plata, y de ahora.
        and upper(coalesce(s.tipo, s.metadata->>'tipo', '')) in ('CARGA','RETIRO')
        and s.created_at > now() - interval '24 hours'
        and ( p_pc_codigos is null or array_length(p_pc_codigos, 1) is null
              or upper(coalesce(s.pc_codigo, '')) = any (select upper(x) from unnest(p_pc_codigos) x) )
    ), nuevos as (
      select lower(btrim(o.usuario)) u from oficina o
      where o.created_at > now() - interval '7 days'
    ), prio as (
      select o.*,
             case when e.u is not null then 0
                  when not exists (select 1 from public.historial_ops h
                                    where lower(btrim(h.usuario)) = lower(btrim(o.usuario))) then 1
                  else 2 end as grupo
      from oficina o
      left join esperando e on e.u = lower(btrim(o.usuario))
      where e.u is not null or lower(btrim(o.usuario)) in (select u from nuevos)
    ), resto as (
      select o.*, 3 as grupo from oficina o
      where o.id not in (select p.id from prio p)
      order by o.id desc
      limit (v_off + v_lim)
    ), juntos as (
      select * from prio union all select * from resto
    )
    select j.usuario,
           coalesce(nullif(btrim(j.telefono_canon), ''), nullif(btrim(j.telefono_raw), '')),
           j.titular, j.estado_vinculo, j.app_instalada, j.pc_codigo, j.created_at,
           case j.grupo when 0 then 'esperando' when 1 then 'sin_operar'
                        when 2 then 'alta_nueva' else 'registrado' end,
           (select count(*) from oficina)
    from juntos j
    order by j.grupo, j.id desc
    limit v_lim offset v_off;
  end if;
end
$function$;
