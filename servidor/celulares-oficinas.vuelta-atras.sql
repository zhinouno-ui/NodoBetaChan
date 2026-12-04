-- Vuelta atrás de celulares-oficinas.sql. NODO operativo sin la llamada queda como antes (sin "Celulares").
drop function if exists public.admin_set_celulares(text, text, boolean, text);
drop function if exists public.admin_get_celulares(text);
drop function if exists public.panel_get_celulares(text, text);
drop table if exists public.celulares_oficinas;
