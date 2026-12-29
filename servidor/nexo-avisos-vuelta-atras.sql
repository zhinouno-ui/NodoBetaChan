-- Saca los avisos fijos. Para sólo apagarlos: update public.nexo_oficinas set avisos = false;
drop function if exists public.landing_avisos_v1(text, text, text, jsonb, bigint[], bigint);
drop function if exists public.nexo_jugador_ve_v1(text, text, text);
drop function if exists public._nexo_jugador_hechos(text, text);
drop function if exists public.nexo_aviso_quitar_v1(text, text, text, bigint);
drop function if exists public.nexo_aviso_mandar_v1(text, text, text, text, text, text);
drop function if exists public._nexo_avisos_json(text, text, boolean);
drop table if exists public.jugador_avisos;
drop table if exists public.jugador_pantalla;
create or replace function public.nexo_estado_v1(p_secret text, p_pc_codigo text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._panel_data_auth(p_secret) then raise exception 'no-auth'; end if;
  return coalesce((select jsonb_build_object('ok', true, 'nexo', nexo, 'espera', espera) from public.nexo_oficinas
                    where pc_codigo = upper(btrim(coalesce(p_pc_codigo, '')))), jsonb_build_object('ok', true, 'nexo', false, 'espera', false));
end $f$;
alter table public.nexo_oficinas drop column if exists avisos;
