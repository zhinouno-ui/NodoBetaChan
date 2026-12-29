-- Vuelta atrás de nexo-textos-y-unir.sql: se sacan las funciones nuevas y las dos que sumaban un dato vuelven a como estaban
-- (md5 nexo_cartel_v1 168833c67ceef7a1f918cda9c0de34ed, nexo_ficha_v1 0d52b26644fcc0e86f02919df99b6c1f).
-- Las tablas quedan, sin permisos para nadie: tienen los textos, los envíos y cómo estaba cada usuario antes de unirlo.
-- Lo que ya se unió sigue unido (son vínculos DUPLICADO, como los que marca NODO al validar un teléfono).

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

do $$ declare r record; begin
  for r in select p.oid::regprocedure f from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('nexo_textos_v1', 'nexo_texto_guardar_v1', 'nexo_avisar_v1', 'nexo_avisar_fin_v1', 'nexo_avisos_v1', 'nexo_unidos_v1', 'nexo_unir_v1', 'nexo_separar_v1', '_nexo_unido_de', '_nexo_unidos', '_nexo_textos') loop
    execute format('drop function %s', r.f);
  end loop;
end $$;
drop index if exists public.upv_duplicados;
-- Para borrar también lo guardado: drop table public.nexo_aviso_envios, public.nexo_avisos, public.nexo_textos, public.nexo_unidos;
