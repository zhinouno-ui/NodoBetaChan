-- Vuelta atrás de servidor/jugadores-buscar-por-titular.sql: el buscador vuelve a ser el de antes del 16/12
-- (md5 de la definición: e2cf51664c59a93bd0d672f2eeb40ff6) y se borra la tabla de titulares vistos.

drop trigger if exists trg_titular_visto on public.historial_ops;
drop function if exists public._nodo_titular_visto();

CREATE OR REPLACE FUNCTION public.panel_crm_vinculos_listar(p_pc_codigos text[], p_q text DEFAULT NULL::text, p_limit integer DEFAULT 10, p_offset integer DEFAULT 0, p_secret text DEFAULT NULL::text)
 RETURNS TABLE(usuario text, telefono text, titular text, estado_vinculo text, app_instalada boolean, pc_codigo text, created_at timestamp with time zone, motivo text, total bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_lim int := least(greatest(coalesce(p_limit, 10), 1), 200);
  v_off int := greatest(coalesce(p_offset, 0), 0);
  v_q   text := nullif(btrim(coalesce(p_q, '')), '');
  v_qd  text := nullif(regexp_replace(coalesce(p_q, ''), '\D', '', 'g'), '');
begin
  if not public._panel_crm_auth('panel_crm_vinculos_listar', p_secret) then
    raise exception 'NO_AUTORIZADO';
  end if;

  if v_q is not null then
    return query
    with base as (
      select v.usuario, v.telefono_raw, v.telefono_canon, v.titular, v.estado_vinculo,
             v.app_instalada, v.pc_codigo, v.created_at, v.id,
             case
               when lower(v.usuario) = lower(v_q) then 'exacto'
               when lower(v.usuario) like '%' || lower(v_q) || '%' then 'usuario'
               when v_qd is not null and length(v_qd) >= 6
                    and right(regexp_replace(coalesce(v.telefono_canon, v.telefono_raw, ''), '\D', '', 'g'), 10)
                        = right(v_qd, 10) then 'telefono'
               when lower(coalesce(v.titular, '')) like '%' || lower(v_q) || '%' then 'titular'
               else 'otro'
             end as motivo
      from public.usuarios_portal_vinculos v
      where coalesce(btrim(v.usuario), '') <> ''
        and ( p_pc_codigos is null or array_length(p_pc_codigos, 1) is null
              or upper(coalesce(v.pc_codigo, '')) = any (select upper(x) from unnest(p_pc_codigos) x) )
        and ( lower(v.usuario) like '%' || lower(v_q) || '%'
              or lower(coalesce(v.titular, '')) like '%' || lower(v_q) || '%'
              or ( v_qd is not null and length(v_qd) >= 6
                   and right(regexp_replace(coalesce(v.telefono_canon, v.telefono_raw, ''), '\D', '', 'g'), 10)
                       = right(v_qd, 10) ) )
    )
    select b.usuario,
           coalesce(nullif(btrim(b.telefono_canon), ''), nullif(btrim(b.telefono_raw), '')),
           b.titular, b.estado_vinculo, b.app_instalada, b.pc_codigo, b.created_at,
           b.motivo, (select count(*) from base)
    from base b
    order by case b.motivo when 'exacto' then 0 when 'usuario' then 1 when 'telefono' then 2
                           when 'titular' then 3 else 4 end,
             b.id desc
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

drop table if exists public.usuarios_titulares_vistos;
-- _nodo_tit_norm queda: también la usa cobro-cruce.sql (el cruce de cuentas de cobro de los retiros).
-- drop function if exists public._nodo_tit_norm(text);
