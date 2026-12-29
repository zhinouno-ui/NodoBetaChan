-- Vuelta atrás de nexo-apartado.sql. Todo era nuevo: se sacan las funciones y nada de lo anterior cambia.
-- Para apagar sin sacar nada: update public.nexo_oficinas set nexo = false, espera = false where true;
-- Las tablas quedan (tienen lo que anotaron los operadores), sin permisos para nadie. Para borrarlas también, el bloque de abajo.
do $$ declare r record; begin
  for r in select p.oid::regprocedure f from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname ~ '^_?nexo_' or p.proname = 'landing_carga_espera_v1') loop
    execute format('drop function %s', r.f);
  end loop;
end $$;
-- drop table public.nexo_tanda_filas, public.nexo_tandas, public.nexo_nombres, public.nexo_cuentas, public.nexo_jugadores,
--   public.nexo_ritmo, public.nexo_ritmo_estado, public.nexo_actividad, public.nexo_oficinas;
-- La columna nexo_oficinas.agente_dias y el campo "rechazadas" de nexo_cartel_v1 (26 y 29/12) son agregados: nadie más los lee.
