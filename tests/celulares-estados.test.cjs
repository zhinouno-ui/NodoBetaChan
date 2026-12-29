const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { createEstados, PROGRAMA } = require('../main/celulares-estados');

// Los Estados de WhatsApp adentro de NODO (Juan, 4/12, 21/12 y 29/12): el mismo programa de NODO Celulares
// (celulares/estados), en la PC del operador y sólo mientras la ventana de Celulares está abierta.

const RAIZ = path.join(__dirname, '..');
const ESTADOS = path.dirname(PROGRAMA);
const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nodo-estados-'));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ── El proceso (main/celulares-estados.js) ─────────────────────────────────────────────────────────
function procesos() {
  const hechos = [];
  const fork = (programa, _a, op) => {
    const p = Object.assign(new EventEmitter(), { programa, op, mensajes: [], muerto: false });
    p.postMessage = (m) => { p.mensajes.push(m); };
    p.kill = () => { if (!p.muerto) { p.muerto = true; p.emit('exit', 0); } };
    hechos.push(p);
    return p;
  };
  return { hechos, utilityProcess: { fork } };
}
const crear = (mas) => { const p = procesos(); return { ...p, estados: createEstados({ utilityProcess: p.utilityProcess, userDataPath: 'C:\\datos', env: { SystemRoot: 'C:\\Windows', PATH: 'x', PANEL_DATA_SECRET: 's', SUPABASE_ANON_KEY: 'a' }, espera: 60, ...mas }) }; };

test('proceso: arranca con una llave nueva, su carpeta por oficina y sin las claves de NODO', async () => {
  const { hechos, estados } = crear();
  const listo = estados.iniciar('p4');
  hechos[0].emit('message', { tipo: 'listo', puerto: 50123 });
  const r = await listo, { env } = hechos[0].op;
  assert.equal(r.origen, 'http://127.0.0.1:50123');
  assert.equal(r.url, `http://127.0.0.1:50123/?llave=${env.NC_LLAVE}`);
  assert.match(env.NC_LLAVE, /^[0-9a-f]{48}$/);
  assert.equal(env.GALERIA_DATOS, path.join('C:\\datos', 'celulares-estados', 'P4'));
  assert.deepEqual(Object.keys(env).sort(), ['GALERIA_DATOS', 'NC_LLAVE', 'NC_MODO', 'PATH', 'SystemRoot']);
  assert.equal(hechos[0].programa, PROGRAMA);
  assert.ok(fs.existsSync(PROGRAMA));
  assert.equal((await estados.iniciar('P4')).origen, r.origen, 'para la misma oficina es el mismo');
  assert.equal(hechos.length, 1);
  estados.iniciar('../P5').then(() => {});
  assert.deepEqual(hechos[0].mensajes, [{ tipo: 'salir' }], 'para otra oficina, el anterior guarda y se va');
  assert.equal(hechos[1].op.env.GALERIA_DATOS, path.join('C:\\datos', 'celulares-estados', '___P5'), 'el código no puede salirse de la carpeta');
  assert.notEqual(hechos[1].op.env.NC_LLAVE, env.NC_LLAVE);
  estados.detener(); hechos.forEach(p => p.kill());
});

test('proceso: si no arranca o no se puede crear, no traba la ventana', async () => {
  const { hechos, estados } = crear();
  assert.equal(await estados.iniciar('P4'), null, 'no contestó a tiempo');
  hechos[0].kill();
  const roto = crear({ utilityProcess: { fork: () => { throw new Error('no se puede'); } } });
  assert.equal(await roto.estados.iniciar('P4'), null);
  const muere = crear();
  const listo = muere.estados.iniciar('P4');
  muere.hechos[0].kill();
  assert.equal(await listo, null);
  const otra = muere.estados.iniciar('P4');
  muere.hechos[1].emit('message', { tipo: 'listo', puerto: 50001 });
  assert.ok(await otra, 'la próxima vez prueba de nuevo');
  muere.estados.detener(); muere.hechos[1].kill();
});

test('proceso: avisa si se cae solo, no cuando lo apaga NODO; una ventana vieja no apaga los de otra', async () => {
  const { hechos, estados } = crear();
  const abrir = async (n, puerto) => { const l = estados.iniciar('P4'); hechos[n].emit('message', { tipo: 'listo', puerto }); return l; };
  let caidas = 0;
  await abrir(0, 50001);
  estados.alCaer(() => { caidas++; });
  hechos[0].kill();
  assert.equal(caidas, 1);
  const b = await abrir(1, 50002);
  estados.alCaer(() => { caidas++; });
  estados.detener('http://127.0.0.1:50001');
  assert.deepEqual(hechos[1].mensajes, [], 'esa dirección ya no es la que corre');
  estados.detener(b.origen);
  assert.deepEqual(hechos[1].mensajes, [{ tipo: 'salir' }]);
  hechos[1].kill();
  assert.equal(caidas, 1);
});

test('proceso: si los tiene abiertos otro NODO de esta PC, no se abren dos veces y se sabe por qué', async () => {
  const { hechos, estados } = crear();
  let listo = estados.iniciar('P4');
  hechos[0].emit('message', { tipo: 'ocupado' });
  assert.equal(await listo, null);
  assert.equal(estados.motivo, 'ocupado');
  hechos[0].kill();
  listo = estados.iniciar('P4');
  assert.equal(estados.motivo, '', 'cada intento empieza de cero');
  hechos[1].emit('message', { tipo: 'listo', puerto: 50001 });
  assert.ok(await listo);
  estados.detener(); hechos[1].kill();
});

// ── El programa, de verdad, en el modo de NODO ─────────────────────────────────────────────────────
async function programa(t, datos = carpeta()) {
  const env = { NC_MODO: 'nodo', NC_LLAVE: 'LLAVE-DE-PRUEBA', GALERIA_DATOS: datos };
  for (const k of ['SystemRoot', 'windir', 'TEMP', 'TMP', 'PATH', 'Path', 'HOME']) if (process.env[k]) env[k] = process.env[k];
  fs.rmSync(path.join(datos, 'puerto.txt'), { force: true });
  const p = spawn(process.execPath, [PROGRAMA], { env, stdio: 'ignore', windowsHide: true });
  const apagar = async () => { if (p.exitCode === null && p.signalCode === null) { p.kill(); await new Promise((r) => p.once('exit', r)); } };
  t.after(apagar);
  let puerto = 0;
  for (let i = 0; i < 100 && !puerto; i++) { await espera(50); try { puerto = Number(fs.readFileSync(path.join(datos, 'puerto.txt'), 'utf8')); } catch (_) {} }
  const base = `http://127.0.0.1:${puerto}`;
  const pedir = async (ruta, cuerpo, mas = {}) => {
    const r = await fetch(base + ruta, { headers: { cookie: 'nodo_llave=LLAVE-DE-PRUEBA', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) }, ...(cuerpo ? { method: 'POST', body: JSON.stringify(cuerpo) } : {}), redirect: 'manual', ...mas });
    return { status: r.status, cookie: r.headers.get('set-cookie') || '', datos: await r.json().catch(() => null) };
  };
  const subir = (i, extra = '') => pedir(`/api/subir?carpeta=General&nombre=flyer${i}.jpg${extra}`, null, { method: 'PUT', body: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('flyer ' + i)]) });
  const estado = async () => (await pedir('/api/estado')).datos;
  return { base, datos, pedir, subir, estado, apagar };
}
const CELULARES = [
  { serial: 'S1', nombre: 'PRINCIPAL 1', visible: true }, { serial: 'S2', nombre: 'PRINCIPAL 2', visible: true }, { serial: 'S3', nombre: 'SOPORTE 1', visible: true },
  { serial: 'S4', nombre: 'DEMONTE1', visible: true }, { serial: 'S5', nombre: 'PRINCIPAL DE OTRA', visible: false },
];
const turno = (e, nombre) => { const l = e.config.lineas.find(x => x.nombre === nombre), f = Object.keys(e.plan[l.id] || {}).sort()[0]; return { linea: l.id, fecha: f, turno: e.config.turnos.at(-1).id }; };
const slot = (e, nombre) => { const s = turno(e, nombre); return s.fecha ? e.plan[s.linea][s.fecha][s.turno] : null; };

test('programa: sólo entra la ventana de NODO, y no trae nada de ADB ni de vincular PCs', async (t) => {
  const { base, pedir } = await programa(t);
  assert.equal((await fetch(base + '/api/estado')).status, 403);
  assert.equal((await fetch(base + '/?llave=otra', { redirect: 'manual' })).status, 403);
  const r = await fetch(base + '/?llave=LLAVE-DE-PRUEBA', { redirect: 'manual' });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/', 'la llave no queda en la dirección');
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  for (const ruta of ['/api/adb/estado', '/api/dispositivos', '/api/oficinas', '/vincular', '/sw.js', '/api/clave']) assert.equal((await pedir(ruta)).status, 404, ruta);
  for (const ruta of ['/telefonos.js', '/en-el-celular.js', '/app.js']) assert.equal((await fetch(base + ruta, { headers: { cookie: 'nodo_llave=LLAVE-DE-PRUEBA' } })).status, 200, ruta);
});

test('programa: cada celular es una línea; lo recién subido ya sale repartido; los de billeteras no llevan flyers', async (t) => {
  const { pedir, subir, estado } = await programa(t);
  assert.deepEqual((await pedir('/api/nodo/celulares', { celulares: CELULARES })).datos, { cambio: true });
  assert.deepEqual((await pedir('/api/nodo/celulares', { celulares: CELULARES })).datos, { cambio: false });
  for (let i = 0; i < 9; i++) assert.equal((await subir(i)).status, 200);
  const e = await estado(); // en el acto: antes había que esperar al próximo refresco (45 s) para verlos
  assert.equal(e.enNodo, true);
  assert.deepEqual(e.config.lineas.map(l => l.nombre), CELULARES.map(c => c.nombre), 'la línea de fábrica no aparece');
  for (const n of ['PRINCIPAL 1', 'PRINCIPAL 2', 'SOPORTE 1']) assert.ok(slot(e, n).fotos.length >= 1, n);
  assert.equal(slot(e, 'DEMONTE1'), null, 'es el celular de una billetera');
  assert.equal(slot(e, 'PRINCIPAL DE OTRA'), null, 'esta oficina eligió no verlo');
  // Cambia el nombre en el servidor de la encargada: es el mismo celular y conserva lo suyo.
  const antes = slot(e, 'PRINCIPAL 1').fotos;
  await pedir('/api/nodo/celulares', { celulares: [{ ...CELULARES[0], nombre: 'PRINCIPAL UNO' }] });
  const e2 = await estado();
  assert.deepEqual(slot(e2, 'PRINCIPAL UNO').fotos, antes);
  assert.equal(e2.config.lineas.length, 5, 'los que faltan un rato no se pierden');
  // Que uno de billetera también suba, y que otro deje de subir.
  await pedir('/api/nodo/sube-estados', { linea: turno(e2, 'DEMONTE1').linea, sube: true });
  await pedir('/api/nodo/sube-estados', { linea: turno(e2, 'SOPORTE 1').linea, sube: false });
  const e3 = await estado();
  assert.ok(slot(e3, 'DEMONTE1').fotos.length >= 1);
  assert.equal(slot(e3, 'SOPORTE 1'), null);
  // Guardar Ajustes no toca los celulares.
  await pedir('/api/config', { lineasComparten: true });
  assert.deepEqual((await estado()).config.lineas.map(l => [l.nombre, l.estados !== false, !!l.oculta]), [['PRINCIPAL UNO', true, false], ['PRINCIPAL 2', true, false], ['SOPORTE 1', false, false], ['DEMONTE1', true, false], ['PRINCIPAL DE OTRA', true, true]]);
});

test('programa: mandado y publicado son dos cosas; copiar a todos respeta lo ya mandado; queda guardado', async (t) => {
  const a = await programa(t);
  await a.pedir('/api/nodo/celulares', { celulares: CELULARES });
  for (let i = 0; i < 9; i++) await a.subir(i);
  let e = await a.estado();
  const uno = turno(e, 'PRINCIPAL 1'), dos = turno(e, 'PRINCIPAL 2');
  await a.pedir('/api/plan/marcar', { ...dos, enviado: true });
  e = await a.estado();
  assert.ok(slot(e, 'PRINCIPAL 2').enviado > 0 && !slot(e, 'PRINCIPAL 2').publicado, 'mandado al celular no es publicado');
  const suyos = slot(e, 'PRINCIPAL 2').fotos;
  assert.deepEqual((await a.pedir('/api/plan/copiar', uno)).datos, { copiados: 1, salteados: 1 });
  e = await a.estado();
  assert.deepEqual(slot(e, 'SOPORTE 1').fotos, slot(e, 'PRINCIPAL 1').fotos);
  assert.deepEqual(slot(e, 'PRINCIPAL 2').fotos, suyos);
  await a.pedir('/api/plan/marcar', { ...dos, publicado: true });
  await espera(700); // guarda a los 0,4 s
  await a.apagar();
  const b = await programa(t, a.datos);
  e = await b.estado();
  assert.ok(slot(e, 'PRINCIPAL 2').publicado > 0, 'cerrar la ventana no pierde nada');
  await b.pedir('/api/plan/marcar', { ...dos, liberar: true });
  e = await b.estado();
  assert.ok(!slot(e, 'PRINCIPAL 2').publicado && !slot(e, 'PRINCIPAL 2').enviado, 'y se puede volver atrás');
});

test('programa: uno solo por carpeta; el segundo espera a que el primero termine y lee lo último', { skip: process.platform !== 'win32' }, async (t) => {
  const a = await programa(t);
  await a.pedir('/api/nodo/celulares', { celulares: CELULARES });
  const segundo = programa(t, a.datos);
  await espera(900);
  assert.equal(fs.existsSync(path.join(a.datos, 'puerto.txt')), false, 'no arrancó: no escribió su puerto');
  assert.equal((await a.estado()).config.lineas.length, 5, 'y el primero sigue andando');
  await a.apagar();
  const b = await segundo;
  assert.equal((await b.estado()).config.lineas.length, 5);
});

test('programa: lo que manda un celular queda para aprobar, con su nombre, y no sale hasta que lo aprueben', async (t) => {
  const { pedir, subir, estado } = await programa(t);
  await pedir('/api/nodo/celulares', { celulares: CELULARES });
  await subir(1);
  const r = await pedir('/api/subir?carpeta=Para%20revisar&nombre=foto.jpg&por=PRINCIPAL%201', null, { method: 'PUT', body: Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]) });
  const { id, por, carpeta: donde } = r.datos.foto;
  assert.deepEqual([por, donde], ['PRINCIPAL 1', 'Para revisar']);
  const enPlan = (e) => JSON.stringify(e.plan).includes(id);
  assert.ok(!enPlan(await estado()));
  await pedir('/api/aprobar', { id, carpeta: 'Bonos' });
  assert.ok(enPlan(await estado()), 'aprobada, entra en los turnos que faltan');
});

test('programa: lo que el celular no puede compartir se frena al subirlo, con el motivo', async (t) => {
  const { pedir, estado } = await programa(t);
  const subir = (nombre, bytes) => pedir(`/api/subir?carpeta=General&nombre=${nombre}`, null, { method: 'PUT', body: Buffer.alloc(bytes, 7) });
  assert.match((await subir('iphone.mov', 50)).datos.error, /no comparte archivos \.mov\. Subilo en JPG o MP4/);
  assert.match((await subir('foto.heic', 50)).datos.error, /\.heic/);
  assert.match((await subir('largo.mp4', 48e6 + 1)).datos.error, /pesa 48 MB y el celular acepta hasta 48/);
  for (const n of ['a.jpg', 'b.PNG', 'c.webm']) assert.equal((await subir(n, n.charCodeAt(0))).status, 200, n);
  assert.equal((await estado()).fotos.length, 3);
});

test('en NODO Celulares, copiar a todas las líneas no existe: son de varias oficinas', () => {
  const s = fs.readFileSync(path.join(ESTADOS, 'server.js'), 'utf8');
  assert.match(s, /'\/api\/plan\/copiar', async \(req, res\) => \{\n\s+if \(!EN_NODO\) return noEncontrado\(res\);/);
});

// ── Lo que se arma en el celular (celulares/estados/public/en-el-celular.js) ───────────────────────
function enElCelular() {
  const window = {};
  new Function('window', fs.readFileSync(path.join(ESTADOS, 'public', 'en-el-celular.js'), 'utf8'))(window);
  return window.enElCelular;
}
const guionDe = (html) => /<script>([\s\S]*)<\/script>/.exec(html)[1];

test('celular: las páginas no dejan pasar un nombre raro como código y su guion es válido', () => {
  const { paginaPublicar, paginaMandar } = enElCelular();
  const malo = '</script><img src=x onerror=alert(1)>';
  for (const html of [paginaPublicar({ celular: malo, titulo: malo, fotos: [{ ruta: '/f/1', nombre: malo, tipo: 'image/jpeg', video: false }] }), paginaMandar({ celular: malo })]) {
    assert.ok(!html.includes('<img src=x'), 'escapado');
    assert.equal(html.split('</script>').length, 2, 'un solo cierre: el de la página');
    assert.doesNotThrow(() => new Function(guionDe(html)));
    assert.ok(!/oficina/i.test(html));
  }
});

test('celular: más de 10 flyers van en tandas, y recién al final pregunta si salió', async () => {
  const { paginaPublicar } = enElCelular();
  const fotos = Array.from({ length: 12 }, (_, i) => ({ ruta: '/f/' + (i + 1), nombre: `estado-${i + 1}.jpg`, tipo: 'image/jpeg', video: false }));
  const dichos = [], tandas = [], nodos = {};
  const nodo = (id) => (nodos[id] = nodos[id] || { id, hidden: id === 'fin', append() {}, click() {} });
  const correr = new Function('document', 'navigator', 'fetch', 'nodoAviso', 'URL', 'File', guionDe(paginaPublicar({ celular: 'P', titulo: 'T', fotos })) + ';return{compartir}');
  const { compartir } = correr(
    { getElementById: nodo, createElement: () => ({}) }, { canShare: ({ files }) => files.length <= 10, share: async ({ files }) => { tandas.push(files.map(f => f.name)); } },
    async (ruta) => ({ blob: async () => ruta }), (m) => dichos.push(JSON.parse(m).que), { createObjectURL: () => 'blob:' }, class { constructor(_p, name) { this.name = name; } });
  for (let i = 0; i < 50 && !dichos.length; i++) await espera(5);
  assert.deepEqual(dichos, ['lista']);
  assert.equal(nodo('compartir').textContent, 'Compartir en WhatsApp (1 de 2)');
  await compartir();
  assert.ok(nodo('fin').hidden, 'falta una tanda');
  await compartir();
  assert.deepEqual(tandas.map(t => t.length), [10, 2]);
  assert.equal(nodo('fin').hidden, false);
  assert.deepEqual(dichos, ['lista', 'compartida']);
});

test('va adentro del instalador y usa sólo lo que trae Node', () => {
  const { files } = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8')).build;
  assert.ok(files.includes('celulares/estados/**/*'));
  for (const a of [PROGRAMA, path.join(ESTADOS, 'server.js'), ...fs.readdirSync(path.join(ESTADOS, 'lib')).map(x => path.join(ESTADOS, 'lib', x))]) {
    for (const [, que] of fs.readFileSync(a, 'utf8').matchAll(/require\(['"]([^'"]+)['"]\)/g)) assert.ok(que.startsWith('.') || require('node:module').isBuiltin(que), path.basename(a) + ' pide ' + que);
  }
});

// Juan, 29/12: "una rotación entre carpetas de estados por día: una de explicación del panel, otra de flyers comunes y otra de premios".
test('una carpeta por día: en orden, sin gastar un día en la vacía ni en la que ese día no va', () => {
  const rot = require('../celulares/estados/lib/rotacion');
  const db = { config: { porDia: { activa: true, desde: '2026-12-28', orden: ['A', 'B', 'C'] } }, carpetas: { A: { rot: true }, B: { rot: true }, C: { rot: true } }, fotos: { 1: { carpeta: 'A' }, 3: { carpeta: 'C' } } };
  const van = (dias = 6) => Object.values(rot.carpetasPorDia(db, '2026-12-28', dias)).join('');
  assert.equal(van(), 'ACACAC', 'B no tiene flyers');
  db.fotos[2] = { carpeta: 'B' };
  assert.equal(van(), 'ABCABC');
  db.carpetas.B.dias = [1]; // sólo los lunes: el 28/12 le toca a A, el martes 29 iría B
  assert.equal(van(), 'ACCACC');
  db.carpetas.B.dias = []; db.fotos[2].pausada = true;
  assert.equal(van(), 'ACACAC', 'con todos sus flyers en pausa es como vacía');
  db.config.porDia.activa = false;
  assert.equal(van(3), '', 'apagado no le toca a ninguna');
});

test('una carpeta por día: con pocos flyers cada turno arranca con los de ese día; el turno en curso cambia sólo si lo pide el operador', () => {
  const rot = require('../celulares/estados/lib/rotacion');
  const turnos = [{ id: 'm', hora: '09:00' }, { id: 't', hora: '14:00' }, { id: 'n', hora: '20:00' }], porTurno = { m: 3, t: 3, n: 3 };
  const fotos = {};
  for (let i = 0; i < 24; i++) fotos['f' + i] = { id: 'f' + i, carpeta: i < 4 ? 'Panel' : 'Comunes', subido: i };
  const db = { config: { lineas: [{ id: 'L1', nombre: 'PRINCIPAL 1' }], turnos, cantidades: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, porTurno])), porDia: { activa: true, desde: '2026-12-28', orden: ['Panel', 'Comunes'] } },
    carpetas: { Panel: { rot: true }, Comunes: { rot: true } }, fotos, plan: {} };
  const a = (hora) => new Date(`2026-12-28T${hora}:00`).getTime();
  rot.generar(db, { ahora: a('08:00'), dias: 3 });
  const dia = (f) => turnos.map((x) => db.plan.L1[f][x.id].fotos.map((id) => fotos[id].carpeta[0]).join(''));
  assert.deepEqual(dia('2026-12-28'), ['PPC', 'PCC', 'PCC'], 'los 4 del panel, repartidos en los tres turnos');
  assert.deepEqual(dia('2026-12-29'), ['CCC', 'CCC', 'CCC']);
  // A las 10, el turno de la mañana está en curso.
  const manana = db.plan.L1['2026-12-28'].m, eran = manana.fotos.slice();
  db.config.porDia.desde = '2026-12-27'; // hoy pasa a tocarle a Comunes
  rot.generar(db, { ahora: a('10:00'), dias: 3, modo: 'mezclar' });
  assert.deepEqual([db.plan.L1['2026-12-28'].m.fotos, dia('2026-12-28')[1]], [eran, 'CCC'], 'solo, no le cambia los flyers al que está publicando');
  rot.generar(db, { ahora: a('10:00'), dias: 3, modo: 'mezclar', tambienAhora: true });
  assert.equal(dia('2026-12-28')[0], 'CCC', 'si lo eligió el operador, sí');
  db.config.porDia.desde = '2026-12-28';
  const aMano = db.plan.L1['2026-12-28'].m = { fotos: ['f9', 'f10', 'f11'], manual: true };
  rot.generar(db, { ahora: a('10:00'), dias: 3, modo: 'mezclar', tambienAhora: true });
  assert.deepEqual(db.plan.L1['2026-12-28'].m.fotos, aMano.fotos, 'lo que puso a mano queda');
});

test('programa: una carpeta distinta cada día; lo mandado no se toca, se puede cambiar cuál va hoy y apagarlo', async (t) => {
  const { pedir, estado } = await programa(t);
  const [PANEL, COMUNES, PREMIOS] = ['Explicación del panel', 'Flyers comunes', 'Premios'];
  let n = 0;
  const subirA = (c) => Promise.all(Array.from({ length: 10 }, () => { const i = n++; return pedir(`/api/subir?carpeta=${encodeURIComponent(c)}&nombre=f${i}.jpg`, null, { method: 'PUT', body: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('flyer ' + i)]) }); }));
  await pedir('/api/nodo/celulares', { celulares: CELULARES.slice(0, 2) });
  assert.equal((await estado()).tocan, undefined, 'de fábrica no cambia nada');
  assert.equal((await pedir('/api/nodo/por-dia', { activa: true, orden: [], crear: true })).status, 200);
  await subirA(PANEL); await subirA(COMUNES); await subirA(PREMIOS);
  let e = await estado();
  assert.deepEqual(e.config.porDia.orden, [PANEL, COMUNES, PREMIOS]);
  const dias = Object.keys(e.tocan).sort(), linea = e.config.lineas[0].id, ultimo = e.config.turnos.at(-1).id;
  assert.equal(dias[0], e.hoy, 'de los días que ya pasaron no se inventa cuál fue');
  const tocan = (cuantos) => dias.slice(0, cuantos).map((f) => e.tocan[f]);
  const salen = (f) => [...new Set(Object.values(e.plan[linea][f]).flatMap((s) => s.fotos.map((id) => e.fotos.find((x) => x.id === id).carpeta)))];
  assert.deepEqual(tocan(4), [PANEL, COMUNES, PREMIOS, PANEL]);
  assert.deepEqual([salen(dias[1]), salen(dias[2]), salen(dias[3])], [[COMUNES], [PREMIOS], [PANEL]], 'con flyers de sobra salen sólo los de ese día');
  // Mandado al celular: aunque cambie el orden, ese turno queda como está.
  const mandado = { linea, fecha: dias[1], turno: ultimo }, suyos = e.plan[linea][dias[1]][ultimo].fotos;
  await pedir('/api/plan/marcar', { ...mandado, enviado: true });
  await pedir('/api/nodo/por-dia', { hoy: PREMIOS });
  e = await estado();
  assert.deepEqual(tocan(3), [PREMIOS, PANEL, COMUNES]);
  assert.deepEqual(e.plan[linea][dias[1]][ultimo].fotos, suyos);
  assert.deepEqual(salen(dias[2]), [COMUNES]);
  // Un flyer que pasa a otra carpeta sale con la nueva; y cambiarle el nombre a la carpeta no la saca de la vuelta.
  const uno = e.plan[linea][dias[2]][ultimo].fotos[0];
  await pedir('/api/fotos/editar', { ids: [uno], carpeta: PANEL });
  await pedir('/api/carpetas/editar', { nombre: PREMIOS, nuevoNombre: 'Sorteos' });
  await pedir('/api/nodo/por-dia', {});
  e = await estado();
  assert.ok(!Object.values(e.plan[linea][dias[2]]).some((s) => s.fotos.includes(uno)));
  assert.deepEqual([e.config.porDia.orden, tocan(3)], [[PANEL, COMUNES, 'Sorteos'], ['Sorteos', PANEL, COMUNES]]);
  await pedir('/api/nodo/por-dia', { activa: false });
  e = await estado();
  assert.equal(e.tocan, undefined);
  assert.deepEqual(e.config.porDia.orden, [PANEL, COMUNES, 'Sorteos'], 'si lo vuelve a prender no hay que armarlo de nuevo');
});
