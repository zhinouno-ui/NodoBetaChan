-- Vuelta atrás de cobro-cruce.sql: saca el disparador, las funciones y las dos tablas.
-- _nodo_tit_norm queda: la usa también jugadores-buscar-por-titular.sql (tiene su propia vuelta atrás).
drop trigger if exists trg_cobro_uso on public.historial_ops;
drop function if exists public._nodo_cobro_uso();
drop function if exists public.nodo_cobro_cruce_v1(text, text, text, text[], text);
drop function if exists public.nodo_cobro_decidir_v1(text, text, text, jsonb, text, text, text, bigint, numeric);
drop function if exists public.nodo_cobro_usuario_v1(text, text);
drop function if exists public._nodo_cobro_cuentas(text);
drop function if exists public._nodo_cobro_titular(text);
drop function if exists public._nodo_cuenta_norm(text);
drop function if exists public._nodo_tit_clave(text);
drop table if exists public.cobro_decisiones;
drop table if exists public.cobro_usos;
