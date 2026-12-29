-- Vuelve panel_get_celulares a como estaba antes del 21/12 (sin configurado ni apagado).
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
  if r.pc_codigo is null or r.habilitado is not true or btrim(r.enlace) = '' then
    return jsonb_build_object('ok', true, 'habilitado', false);
  end if;
  return jsonb_build_object('ok', true, 'habilitado', true, 'enlace', btrim(r.enlace));
end $function$;
