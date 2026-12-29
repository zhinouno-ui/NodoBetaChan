-- Cartel nuevo de Aprobar (renderer/portal/cartel-aprobar.js): cuando una cuenta de cobro ya cobró con otro
-- usuario, el cartel muestra cuándo cobró cada uno a esa cuenta (una barra por usuario) y las notas que se
-- dejaron sobre esa cuenta. Sólo lee: cobro_usos y cobro_decisiones (servidor/cobro-cruce.sql).
-- Vuelta atrás: servidor/cobro-cuenta-linea-vuelta-atras.sql
--
-- p_pc_codigo no se usa para leer: va igual que en las otras funciones de cobro, que lo reciben todas.
-- Devuelve:
--   usuarios: [{ usuario, oficina, veces, primera, ultima, es_este }]   los que cobraron a estas cuentas (12 como mucho,
--             siempre con este usuario), de la primera vez a la última.
--   notas:    [{ usuario, otro, tipo, decision, motivo, alerta, operador, creado, oficina }]   lo anotado sobre estas
--             cuentas, o entre estos usuarios por el titular (20 como mucho, de la más nueva a la más vieja).
create or replace function public.nodo_cobro_cuenta_v1(p_secret text, p_pc_codigo text, p_usuario text, p_cuentas text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uk text := lower(btrim(coalesce(p_usuario, '')));
  v_cuentas text[];
  v_keys text[];
  v_usuarios jsonb;
  v_notas jsonb;
begin
  if not public._panel_data_auth(p_secret) then raise exception 'no-auth'; end if;
  select coalesce(array_agg(distinct c), '{}') into v_cuentas
    from unnest(coalesce(p_cuentas, '{}'::text[])) x(c0)
    cross join lateral (select public._nodo_cuenta_norm(x.c0) as c) y
   where y.c is not null;
  if v_uk = '' or cardinality(v_cuentas) = 0 then
    return jsonb_build_object('ok', true, 'contract', 'nodo.cobro.cuenta.v1', 'usuarios', '[]'::jsonb, 'notas', '[]'::jsonb);
  end if;

  with por_usuario as (
    select u.usuario_key uk,
           (array_agg(u.usuario order by u.creado desc))[1] usuario,
           (array_agg(u.pc_codigo order by u.creado desc))[1] oficina,
           count(*) veces, min(u.creado) primera, max(u.creado) ultima
      from public.cobro_usos u
     where u.cuentas && v_cuentas
     group by u.usuario_key
     order by (u.usuario_key = v_uk) desc, max(u.creado) desc
     limit 12)
  select coalesce(jsonb_agg(jsonb_build_object('usuario', p.usuario, 'oficina', p.oficina, 'veces', p.veces,
                                               'primera', p.primera, 'ultima', p.ultima, 'es_este', p.uk = v_uk)
                            order by p.primera), '[]'::jsonb),
         coalesce(array_agg(p.uk), '{}')
    into v_usuarios, v_keys
    from por_usuario p;
  if not (v_uk = any(v_keys)) then v_keys := v_keys || v_uk; end if;

  select coalesce(jsonb_agg(jsonb_build_object('usuario', k.usuario, 'otro', k.otro_usuario_key, 'tipo', k.tipo,
                                               'decision', k.decision, 'motivo', k.motivo, 'alerta', k.alerta,
                                               'operador', k.operador, 'creado', k.creado, 'oficina', k.pc_codigo)
                            order by k.creado desc), '[]'::jsonb)
    into v_notas
    from (select * from public.cobro_decisiones d
           where d.cuenta = any(v_cuentas)
              or (d.cuenta is null and d.usuario_key = any(v_keys) and d.otro_usuario_key = any(v_keys))
           order by d.creado desc limit 20) k;

  return jsonb_build_object('ok', true, 'contract', 'nodo.cobro.cuenta.v1', 'usuarios', v_usuarios, 'notas', v_notas);
end $$;

revoke all on function public.nodo_cobro_cuenta_v1(text, text, text, text[]) from public;
grant execute on function public.nodo_cobro_cuenta_v1(text, text, text, text[]) to anon, authenticated;
