-- Vuelta atrás de cobro-cuenta-linea.sql. Sin la función, el cartel nuevo muestra la lista de usuarios que ya
-- trae el cruce (sin barras ni notas de la cuenta) y sigue andando.
drop function if exists public.nodo_cobro_cuenta_v1(text, text, text, text[]);
