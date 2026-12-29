-- Una conversacion abierta por jugador en cada oficina (Juan, 16/12: "hace el cambio de servidor").
--
-- Medido el 16/12: 1.177 conversaciones abiertas tenian otra mas nueva del mismo jugador en la misma oficina, y en
-- la lista de NODO el jugador salia dos o tres veces. El Portal ya reusa su conversacion mientras tenga el token;
-- abre otra cuando el jugador entra desde otro telefono o navegador, o borra los datos.
--
-- Lo que NO se hace: devolverle al que abre la conversacion anterior. La funcion esta abierta a anon y el
-- nombre de usuario no prueba quien es: cualquiera que escribiera el usuario de otro se llevaria su
-- conversacion entera (CBU, comprobantes). Por eso se CIERRA la anterior, sin mover nada, y queda en Cerrados.
-- Se deja abierta la que tenga un mensaje del jugador de los ultimos 3 dias sin contestar.
--
-- Vuelta atras: chat-una-abierta-por-jugador-vuelta-atras.sql (reabre lo que se cerro).

create table if not exists public.chat_sesiones_cerradas_por_otra (
  id bigint primary key,
  chat_id text,
  por_sesion bigint,
  cerrada_at timestamptz not null default now()
);
alter table public.chat_sesiones_cerradas_por_otra enable row level security;
revoke all on public.chat_sesiones_cerradas_por_otra from anon, authenticated;

CREATE OR REPLACE FUNCTION public.landing_chat_abrir_v3(p_usuario text, p_telefono text DEFAULT ''::text, p_public_code text DEFAULT NULL::text, p_solicitud_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pc text; v_id bigint; v_token text; v_chat text; v_sol bigint;
begin
  if coalesce(btrim(p_usuario),'') = '' then
    return jsonb_build_object('ok', false, 'motivo', 'usuario_requerido');
  end if;

  v_pc := public._landing_resolver_pc_privado(p_public_code);
  if coalesce(btrim(coalesce(v_pc,'')),'') = '' then
    return jsonb_build_object('ok', false, 'motivo', 'agente_no_resuelto');
  end if;

  -- SEGURIDAD (3/10): esta rama devolvia el chat_token de CUALQUIER solicitud que se le pidiera,
  -- sin comprobar de quien era. Los id son correlativos y la funcion esta abierta a anon, asi que
  -- recorriendo numeros se sacaban tokens de otros jugadores: con eso se leia la conversacion
  -- entera (nombres, CBU, comprobantes) y se escribia haciendose pasar por ellos.
  -- Esto NO frena a nadie legitimo: el dueño sigue recuperando su chat igual.
  if p_solicitud_id is not null then
    select cs.id, cs.chat_public_token into v_id, v_token
      from public.chat_sesiones cs
     where cs.solicitud_id = p_solicitud_id
       and lower(btrim(coalesce(cs.usuario,''))) = lower(btrim(p_usuario))
       and upper(btrim(coalesce(cs.pc_codigo,''))) = upper(btrim(v_pc))
     order by cs.id desc limit 1;
    if v_id is not null then
      return jsonb_build_object('ok', true, 'chat_id', v_id, 'chat_token', v_token,
                                'nueva', false, 'solicitud_id', p_solicitud_id);
    end if;
  end if;

  -- SACADO (3/10, por pedido de Juan): habia un tope de una conversacion por usuario y oficina
  -- por hora, para que no se pudiera llenar la bandeja. Lo saco por dos razones suyas, y tiene
  -- razon en las dos:
  --   1. Contradice lo que pidio esta manana: "hace sencillo, solo hace que se abra otro chat
  --      nuevo". El tope reusaba el viejo, que es justo lo que no queria.
  --   2. Un freno que corta en silencio termina cortando algo importante sin avisarle a nadie.
  -- Lo que SI tapa el agujero sin frenar a nadie es crear la solicitud recien con el primer
  -- mensaje: un chat vacio no llega a la bandeja. Queda pendiente, no es un freno.

  -- Segundo agujero, encontrado probando el primero: aca iba `v_sol := p_solicitud_id` a secas.
  -- Si el numero era de otro jugador, la comprobacion de arriba fallaba pero el numero se seguia
  -- usando igual, asi que el chat del atacante quedaba COLGADO de la solicitud de la victima --
  -- y landing_enviar_mensaje_v2 le copiaba sus mensajes al hilo de ella.
  v_sol := null;
  if p_solicitud_id is not null then
    select s.id into v_sol
      from public.landing_solicitudes s
     where s.id = p_solicitud_id
       and lower(btrim(coalesce(s.usuario,''))) = lower(btrim(p_usuario))
       and upper(btrim(coalesce(s.pc_codigo,''))) = upper(btrim(v_pc))
     limit 1;
  end if;

  -- PUENTE para las versiones viejas: la 2.1.4 arma la lista de chats desde la bandeja de
  -- solicitudes y no sabe leer chat_sesiones. UNA solicitud por conversacion.
  if v_sol is null then
    insert into public.landing_solicitudes
      (pc_codigo, origen, usuario, telefono, tipo, monto, estado, prioridad, metadata)
    values
      (upper(v_pc), 'PORTAL_V16', btrim(p_usuario),
       nullif(btrim(coalesce(p_telefono,'')),''),
       'SOPORTE', 0, 'PENDIENTE', 100,
       jsonb_build_object(
         'tipo',           'SOPORTE',
         'usuario',        btrim(p_usuario),
         'telefono',       btrim(coalesce(p_telefono,'')),
         'pc_codigo',      upper(v_pc),
         'public_code',    coalesce(p_public_code,''),
         'origen_portal',  'PORTAL_V16',
         'created_by_rpc', 'landing_chat_abrir_v3',
         'puente_chat',    true,
         'canal',          'CHAT',
         'chat_thread',    '[]'::jsonb))
    returning id into v_sol;
  end if;

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_chat  := 'CHAT_' || replace(gen_random_uuid()::text, '-', '');

  insert into public.chat_sesiones
    (chat_id, usuario, telefono, pc_codigo, solicitud_id, estado, chat_public_token, created_at)
  values
    (v_chat, btrim(p_usuario), btrim(coalesce(p_telefono,'')), upper(v_pc),
     v_sol, 'ABIERTO', v_token, now())
  returning id into v_id;

  -- Una conversacion abierta por jugador en cada oficina (Juan, 16/12: el mismo jugador salia dos veces en la
  -- lista de NODO). Al abrirse esta, se cierran las anteriores del mismo jugador en la misma oficina, salvo la que
  -- tenga un mensaje del jugador de los ultimos 3 dias sin contestar: esa la tiene que ver un operador. De las
  -- anteriores no se devuelve ni se mueve nada: el nombre de usuario no prueba quien escribe (ver SEGURIDAD).
  -- Lo que se cierra queda anotado en chat_sesiones_cerradas_por_otra para poder volver atras.
  with cerradas as (
    update public.chat_sesiones cs
       set estado = 'CERRADO'
     where lower(btrim(coalesce(cs.usuario,''))) = lower(btrim(p_usuario))
       and upper(btrim(coalesce(cs.pc_codigo,''))) = upper(btrim(v_pc))
       and cs.id <> v_id
       and upper(coalesce(cs.estado,'ABIERTO')) not in ('CERRADO','RESUELTA')
       and (coalesce(cs.ultimo_mensaje, cs.created_at) < now() - interval '3 days'
            or coalesce((select upper(m.tipo_emisor) from public.chat_mensajes m
                          where m.chat_id = cs.chat_id order by m.id desc limit 1), '') <> 'USUARIO')
    returning cs.id, cs.chat_id
  )
  insert into public.chat_sesiones_cerradas_por_otra (id, chat_id, por_sesion)
  select id, chat_id, v_id from cerradas
  on conflict (id) do nothing;

  return jsonb_build_object('ok', true, 'chat_id', v_id, 'chat_token', v_token,
                            'nueva', true, 'solicitud_id', v_sol);
end
$function$;

-- Limpieza de una vez: las duplicadas que ya estaban abiertas, con el mismo criterio.
with ab as (
  select cs.id, cs.chat_id, cs.ultimo_mensaje, cs.created_at,
         first_value(cs.id) over w as nueva,
         row_number() over w as rn
    from public.chat_sesiones cs
   where upper(coalesce(cs.estado,'ABIERTO')) not in ('CERRADO','RESUELTA')
  window w as (partition by upper(btrim(coalesce(cs.pc_codigo,''))), lower(btrim(coalesce(cs.usuario,''))) order by cs.id desc)
), viejas as (
  select ab.* from ab
   where ab.rn > 1
     and (coalesce(ab.ultimo_mensaje, ab.created_at) < now() - interval '3 days'
          or coalesce((select upper(m.tipo_emisor) from public.chat_mensajes m
                        where m.chat_id = ab.chat_id order by m.id desc limit 1), '') <> 'USUARIO')
), cerradas as (
  update public.chat_sesiones cs set estado = 'CERRADO'
    from viejas v where v.id = cs.id
  returning cs.id, cs.chat_id, v.nueva
)
insert into public.chat_sesiones_cerradas_por_otra (id, chat_id, por_sesion)
select id, chat_id, nueva from cerradas
on conflict (id) do nothing;
