// Juan, 1/12: "lo que quiero es que verifiques si el número que ingreso para crear Y VALIDAR sea el mismo del chat,
// por ende se envía la validación, 2+2 es 4". Al crear o validar una cuenta desde el panel de al lado (no desde la
// consulta), los datos iban por el usuario nuevo, que no tiene conversación: no le llegaban al jugador.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const HILOS = fs.readFileSync(path.join(ROOT, 'renderer', 'chat', 'chat-hilos.js'), 'utf8');
const ALTA = fs.readFileSync(path.join(ROOT, 'renderer', 'core', 'cotejo-alta.js'), 'utf8');

function chatDelTelefono(abiertas, actual) {
  const ini = HILOS.indexOf('window.nodoChatDelTelefono=function');
  const fin = HILOS.indexOf('\n  };', ini) + 5;
  const ctx = { window: { __nodoChatCurrentTicket: actual || null }, S: (v) => String(v ?? ''), ticketsAgrupadosFinal: () => abiertas };
  vm.runInNewContext(HILOS.slice(ini, fin), ctx);
  return ctx.window.nodoChatDelTelefono;
}

const consulta = { usuario: 'zz_dup_prueba', telefono: '1111111111' };
const otra = { usuario: 'pepe', telefono: '1144445555' };

test('el teléfono del alta es el de la conversación que el operador tiene en pantalla: va a ésa', () => {
  assert.equal(chatDelTelefono([consulta, otra], consulta)('11 1111-1111'), consulta);
});

test('sin la conversación en pantalla, va a la única abierta con ese teléfono', () => {
  assert.equal(chatDelTelefono([consulta, otra], otra)('+54 9 11 1111 1111'), consulta);
});

test('con dos conversaciones abiertas con ese teléfono no se adivina, y un número corto no vale', () => {
  const dos = [consulta, { usuario: 'otro', telefono: '1111111111' }];
  assert.equal(chatDelTelefono(dos, null)('1111111111'), null);
  assert.equal(chatDelTelefono([consulta], null)('1111'), null);
  assert.equal(chatDelTelefono([otra], null)('1111111111'), null, 'otro teléfono: no se manda a ninguna');
});

test('la validación usa la conversación del teléfono cuando no se abrió desde el chat', () => {
  assert.match(ALTA, /if\(!_destino\)\{ try\{ _destino=\(window\.nodoChatDelTelefono&&window\.nodoChatDelTelefono\(telefono\)\)\|\|false; \}catch\(_e\)\{\} \}/);
  assert.match(ALTA, /\(window\.nodoIniciarChat\|\|window\.nodoEnviarMensajePortal\)\(usuario,msg,_destino\)/);
  // La conversación viaja entera hasta el envío (antes nodoIniciarChat la convertía en true/false).
  assert.match(HILOS, /window\.nodoEnviarMensajePortal\(u,texto,preferirTicketAbierto\|\|false\)/);
  assert.match(HILOS, /typeof preferirTicketAbierto==="object"\?preferirTicketAbierto:window\.__nodoChatCurrentTicket/);
});
