-- Celulares: el servidor manda (Juan, 21/12: "si necesito cambiar la conexión, ¿cómo la desactivo, cómo la apago
-- o cómo cambio el enlace desde el admin, desde NODO, desde supa?").
--
-- panel_get_celulares ya devolvía { ok, habilitado, enlace }, pero "no hay fila" y "la apagaron" se veían igual
-- (habilitado:false). Ahora también dice:
--   configurado  true si la oficina tiene fila en celulares_oficinas
--   apagado      true si la fila existe y habilitado = false  → NODO no abre los celulares de esa oficina
-- Lo demás queda igual, así las versiones instaladas siguen leyendo lo mismo.
-- Se cambia con admin_set_celulares (ya existe) o editando la fila de celulares_oficinas.
create or replace function public.panel_get_celulares(p_secret text, p_pc_codigo text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare r public.celulares_oficinas; v_pc text := upper(btrim(coalesce(p_pc_codigo, '')));
begin
  if not public._panel_data_auth(p_secret) then raise exception 'no-auth'; end if;
  select * into r from public.celulares_oficinas c
   where upper(btrim(c.pc_codigo)) = v_pc
      or regexp_replace(upper(btrim(c.pc_codigo)), '^PC', 'P') = regexp_replace(v_pc, '^PC', 'P')
      or public._normalizar_pc(c.pc_codigo) = public._normalizar_pc(p_pc_codigo)
   order by (upper(btrim(c.pc_codigo)) = v_pc) desc
   limit 1;
  if r.pc_codigo is null then
    return jsonb_build_object('ok', true, 'habilitado', false, 'configurado', false, 'apagado', false);
  end if;
  if r.habilitado is not true then
    return jsonb_build_object('ok', true, 'habilitado', false, 'configurado', true, 'apagado', true);
  end if;
  if btrim(coalesce(r.enlace, '')) = '' then
    return jsonb_build_object('ok', true, 'habilitado', false, 'configurado', true, 'apagado', false);
  end if;
  return jsonb_build_object('ok', true, 'habilitado', true, 'enlace', btrim(r.enlace), 'configurado', true, 'apagado', false);
end $function$;
