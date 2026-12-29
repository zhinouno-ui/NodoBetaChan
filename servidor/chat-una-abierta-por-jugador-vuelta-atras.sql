-- Vuelta atrás de chat-una-abierta-por-jugador.sql: landing_chat_abrir_v3 como estaba el 16/12 antes del cambio,
-- y las conversaciones que cerró la limpieza vuelven a quedar abiertas.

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

  return jsonb_build_object('ok', true, 'chat_id', v_id, 'chat_token', v_token,
                            'nueva', true, 'solicitud_id', v_sol);
end
$function$;

-- Las conversaciones que cerró este cambio (la limpieza y las que se cerraron solas al abrirse otra) vuelven a abiertas.
update public.chat_sesiones cs
   set estado = 'ABIERTO'
  from public.chat_sesiones_cerradas_por_otra c
 where c.id = cs.id
   and cs.estado = 'CERRADO';
drop table if exists public.chat_sesiones_cerradas_por_otra;
