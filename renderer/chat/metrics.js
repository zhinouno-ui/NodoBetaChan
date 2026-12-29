(function(root, factory){
  if(typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.NodoChatMetrics = factory(root);
})(globalThis, function(root){
  'use strict';
  const upper = value => String(value ?? '').trim().toUpperCase();
  const date = value => { const d = new Date(value || 0); return Number.isNaN(d.getTime()) ? 0 : d.getTime(); };
  // Una conversación es un jugador en esta oficina (Juan, 16/12: el chat "no se comporta como tal"). La clave vieja
  // llevaba la solicitud cabecera, que cambia cada vez que el jugador abre otra consulta desde el Portal: con cada
  // consulta nueva se perdía lo leído y volvían a avisar todos sus mensajes juntos.
  function chatKey(ticket) {
    return 'JUGADOR_' + upper(ticket?.usuario || 'usuario').replace(/[^A-Z0-9]/g, '_');
  }
  // La clave de antes de esta versión: USUARIO_<solicitud> (o USUARIO_USUARIO si no había solicitud). Devuelve de qué
  // jugador puede ser. "ANA_1_ANA_1" sirve para los dos casos: por eso son hasta dos.
  function jugadoresDeClaveVieja(key) {
    const k = String(key || ''), i = k.lastIndexOf('_'), m = (k.length - 1) / 2, de = [];
    if(i >= 0 && /^[0-9]+$/.test(k.slice(i + 1))) de.push(k.slice(0, i));
    if(k[m] === '_' && k.slice(m + 1) === k.slice(0, m).replace(/[^A-Z0-9]/g, '_')) de.push(k.slice(0, m));
    return de;
  }
  function esClaveVieja(key, ticket) {
    return jugadoresDeClaveVieja(key).includes(upper(ticket?.usuario || 'usuario'));
  }
  // Las marcas viejas, juntas por jugador una sola vez por lectura. Hay una por consulta y no se borran: una PC que
  // trabaja hace meses tiene miles. Recorrerlas todas por cada chat de la lista trabó P4 de a segundos, cada 4
  // segundos (26/12, desde la versión del 16/12).
  const viejas = new WeakMap();
  function marcasViejas(marks) {
    let porJugador = viejas.get(marks);
    if(porJugador) return porJugador;
    porJugador = new Map();
    for(const k of Object.keys(marks)) {
      const t = date(marks[k]);
      for(const u of jugadoresDeClaveVieja(k)) if(t > (porJugador.get(u) || 0)) porJugador.set(u, t);
    }
    viejas.set(marks, porJugador);
    return porJugador;
  }
  // Hasta cuándo leyó esta PC. Lo leído con la clave vieja sigue valiendo: se toma lo más nuevo de las dos.
  function readMark(ticket, marks) {
    if(!marks) return 0;
    return Math.max(date(marks[chatKey(ticket)]), marcasViejas(marks).get(upper(ticket?.usuario || 'usuario')) || 0);
  }
  // Borra las marcas viejas de este jugador, si tiene. Dice si borró algo.
  function olvidarViejas(ticket, marks) {
    if(!marcasViejas(marks).has(upper(ticket?.usuario || 'usuario'))) return false;
    for(const k of Object.keys(marks)) if(esClaveVieja(k, ticket)) delete marks[k];
    viejas.delete(marks);
    return true;
  }
  // Lo que el chat guarda en la PC (marcas de leído, avisados, aceptados, cerrados). Se vuelve a interpretar sólo si
  // cambió: antes se releía entero por cada chat de la lista, 147 MB cada 20 segundos en P4.
  // Devuelve siempre el mismo objeto: quien lo cambia, lo guarda con `guardar`.
  const memoria = new Map();
  function leerGuardado(clave, almacen = root.localStorage) {
    let texto = null;
    try { texto = almacen.getItem(clave); } catch(_) {}
    const antes = memoria.get(clave);
    if(antes && antes.texto === texto) return antes.valor;
    let valor = null;
    try { valor = JSON.parse(texto); } catch(_) {}
    if(!valor || typeof valor !== 'object') valor = {};
    memoria.set(clave, { texto, valor });
    return valor;
  }
  function guardar(clave, valor, almacen = root.localStorage) {
    viejas.delete(valor);
    const texto = JSON.stringify(valor);
    almacen.setItem(clave, texto);
    memoria.set(clave, { texto, valor });
  }
  // Contrato legacy: una respuesta OPERADOR también corta los pendientes locales.
  // No acredita un recibo remoto de visto. La beta puede entregar el total ya resuelto.
  // Una respuesta automática ("Recibimos tus datos…") no es un operador que leyó: sale con
  // origen OPERADOR y auto:true, y antes apagaba el aviso de una consulta que nadie había visto (6/11).
  function automatico(message) {
    const a = message?.auto ?? message?.AUTO ?? message?.metadata?.auto;
    return a === true || a === 'true';
  }
  function readCutoff(ticket, marks = {}) {
    let cutoff = readMark(ticket, marks);
    for(const message of ticket?.thread || []) {
      if(upper(message.origen) === 'OPERADOR' && !automatico(message)) cutoff = Math.max(cutoff, date(message.fecha));
    }
    return cutoff;
  }
  function unreadForTicket(ticket, marks = {}) {
    if(!ticket || ticket.cerrado) return 0;
    // El número que trae el servidor vale también para un chat que todavía nadie aceptó: el total
    // del servidor lo cuenta, así que la fila tiene que mostrarlo o el total queda sin explicar.
    if(Number.isSafeInteger(ticket._unreadServidor) && ticket._unreadServidor >= 0) return ticket._unreadServidor;
    if(!ticket.accepted) return 0;
    const cutoff = readCutoff(ticket, marks);
    return (ticket.thread || []).filter(m => upper(m.origen) === 'USUARIO' && date(m.fecha) > cutoff).length;
  }
  function snapshot(tickets, marks = {}) {
    const byUser = new Map(), unread = new Map(), signatures = [], list = [];
    let total = 0, accepted = 0;
    for(const ticket of tickets) {
      list.push(ticket);
      const name = upper(ticket.usuario);
      if(!byUser.has(name)) byUser.set(name, ticket);
      const count = unreadForTicket(ticket, marks);
      if(ticket.accepted && !ticket.cerrado) accepted++;
      unread.set(ticket, count);
      total += count;
      const thread = ticket.thread || [], last = thread[thread.length - 1] || {};
      signatures.push([ticket.usuario, ticket.accepted ? 'A' : 'E', ticket.masterId || ticket.solicitudId || '',
        thread.length, count, last.fecha || '', last.mensaje || ''].join(':'));
    }
    // `unread` tiene por clave el OBJETO ticket. Quien lo consulte tiene que buscar el ticket en
    // `tickets` (los mismos objetos de esta pasada): pedirlos de nuevo crea objetos distintos y
    // `unread.get()` no encuentra nada, que es lo que dejaba las filas sin su globito.
    return { byUser, unread, tickets: list, total, accepted, signature: signatures.join('||') };
  }
  function create({ getTickets, readMarks, now = Date.now }) {
    let lastTotal = null, lastAt = 0;
    function read() { return snapshot(getTickets() || [], readMarks() || {}); }
    function stableTotal(real) {
      const current = now();
      if(lastTotal > 0 && real === 0 && current - lastAt < 2200) return lastTotal;
      if(real !== lastTotal) { lastTotal = real; lastAt = current; }
      return real;
    }
    return { read, stableTotal };
  }
  return { create, snapshot, chatKey, esClaveVieja, olvidarViejas, readMark, readCutoff, unreadForTicket, leerGuardado, guardar };
});
