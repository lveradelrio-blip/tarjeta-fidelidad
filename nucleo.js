/*
 * NÚCLEO: reglas de la tarjeta de fidelidad + manejo de datos.
 * Este mismo archivo se usa en dos lugares:
 *   - En el navegador (modo demo, datos guardados en el propio navegador)
 *   - En Google Apps Script (pegado como "nucleo.gs"), con los datos en Google Sheets
 * Si cambias una regla aquí, copia el archivo también a Apps Script.
 */

// Valores por defecto. En producción se pueden cambiar desde la hoja "Config".
var CONFIG_POR_DEFECTO = {
  viajesPorCiclo: 10,      // el viaje N es gratis y el ciclo vuelve a empezar
  viajeDescuento: 5,       // número de viaje con descuento
  pctDescuento: 50,        // % de descuento en ese viaje
  minutosValidezQR: 15,    // minutos que dura el QR de un viaje antes de vencer
  kmCortoMax: 10,          // viajes de hasta estos km van a la tarjeta CORTO
  kmMedianoMax: 30         // de más de kmCortoMax hasta estos km van a MEDIANO; más que esto, LARGO
};

// Cada cliente tiene una tarjeta (con su propio ciclo) por cada tipo de viaje
var CATEGORIAS = ['corto', 'mediano', 'largo'];
var NOMBRES_CATEGORIA = { corto: 'Viajes cortos', mediano: 'Viajes medianos', largo: 'Viajes largos' };

function categoriaDeKm(cfg, km) {
  km = aNumero(km);
  if (km <= cfg.kmCortoMax) return 'corto';
  if (km <= cfg.kmMedianoMax) return 'mediano';
  return 'largo';
}

// Categoría de un viaje ya registrado (los viajes antiguos sin categoría se ubican por sus km)
function categoriaDeViaje(cfg, v) {
  var c = String(v.categoria || '').trim();
  return CATEGORIAS.indexOf(c) >= 0 ? c : categoriaDeKm(cfg, v.km);
}

function rangoCategoria(cfg, c) {
  if (c === 'corto') return 'hasta ' + cfg.kmCortoMax + ' km';
  if (c === 'mediano') return 'más de ' + cfg.kmCortoMax + ' y hasta ' + cfg.kmMedianoMax + ' km';
  return 'más de ' + cfg.kmMedianoMax + ' km';
}

// Columnas de cada hoja / tabla
var TABLAS = {
  Clientes: ['id', 'nombre', 'telefono', 'registrado'],
  Conductores: ['id', 'nombre', 'pin', 'activo', 'rol'],   // rol: admin | conductor
  Viajes: ['token', 'creado', 'conductorId', 'km', 'monto', 'estado', 'clienteId', 'usado',
           'ciclo', 'numeroEnCiclo', 'tipo', 'detalle', 'cobrar', 'categoria'],
  Config: ['clave', 'valor']
};

/* ---------- utilidades ---------- */

// Límites de seguridad
var SEGURIDAD = {
  maxPinFallidos: 15,       // intentos de PIN fallidos (de todos) antes de bloquear el acceso 10 minutos
  maxRegistros: 40,         // registros nuevos permitidos cada 10 minutos
  maxRecuperaFallidos: 15,  // intentos de recuperar tarjeta con nombre incorrecto cada 10 minutos
  largoMinPin: 6
};

/* Números aleatorios seguros (Apps Script o navegador) */
function bytesAleatorios(n) {
  if (typeof Utilities !== 'undefined') {
    var b = [];
    while (b.length < n) {
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random())
        .forEach(function (x) { b.push(x & 255); });
    }
    return b.slice(0, n);
  }
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) return Array.from(crypto.getRandomValues(new Uint8Array(n)));
  var r = []; for (var i = 0; i < n; i++) r.push(Math.floor(Math.random() * 256)); return r;
}

function nuevoId(largo) {
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 símbolos, sin letras confusas
  return bytesAleatorios(largo || 10).map(function (b) { return abc.charAt(b & 31); }).join('');
}

/* Contadores para frenar abusos (si el almacén los soporta) */
function contador(store, clave) { return store.intentos ? store.intentos.leer(clave) : 0; }
function sumar(store, clave) { if (store.intentos) store.intentos.sumar(clave); }
function normalizarNombre(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zñ ]/g, '').trim().split(/\s+/)[0] || '';
}
function redondear(n) { return Math.round(Number(n) * 100) / 100; }
function soloDigitos(t) { return String(t == null ? '' : t).replace(/\D/g, ''); }
function aNumero(v) { return Number(String(v == null ? '' : v).replace(',', '.')); }
function ahoraISO() { return new Date().toISOString(); }
function aFechaMs(v) { return v instanceof Date ? v.getTime() : new Date(v).getTime(); }

/* ---------- REGLA PRINCIPAL ---------- */

/**
 * Calcula el beneficio del viaje que se está registrando.
 * previos = viajes que el cliente ya hizo en el ciclo actual de ESA tarjeta (0 a N-1).
 */
function calcularBeneficio(cfg, previos, km, monto) {
  var n = previos.length + 1;

  if (n === cfg.viajesPorCiclo) {
    var maxKm = previos.reduce(function (m, v) { return Math.max(m, aNumero(v.km) || 0); }, 0);
    var tope = redondear(maxKm); // cubre hasta los km del viaje más largo del ciclo
    if (km <= tope) {
      return { numero: n, tipo: 'gratis', cobrar: 0,
               detalle: 'Viaje GRATIS (cubre hasta ' + tope + ' km)' };
    }
    var exceso = redondear(km - tope);
    return { numero: n, tipo: 'gratis_parcial', cobrar: redondear(monto * exceso / km),
             detalle: 'Gratis hasta ' + tope + ' km; se cobran ' + exceso + ' km de excedente' };
  }

  if (n === cfg.viajeDescuento) {
    return { numero: n, tipo: 'descuento', cobrar: redondear(monto * (1 - cfg.pctDescuento / 100)),
             detalle: cfg.pctDescuento + '% de descuento' };
  }

  return { numero: n, tipo: 'normal', cobrar: redondear(monto), detalle: 'Tarifa normal' };
}

/* ---------- punto de entrada ---------- */

function procesar(store, accion, d) {
  d = d || {};
  var acciones = {
    registrar: accRegistrar,
    cliente: accTarjeta,
    loginConductor: accLoginConductor,
    crearViaje: accCrearViaje,
    reclamarViaje: accReclamarViaje,
    estadoViaje: accEstadoViaje,
    ultimosViajes: accUltimosViajes,
    listarConductores: accListarConductores,
    guardarConductor: accGuardarConductor
  };
  var fn = acciones[accion];
  if (!fn) throw new Error('Acción desconocida: ' + accion);
  return fn(store, leerConfig(store), d);
}

function leerConfig(store) {
  var cfg = {};
  for (var k in CONFIG_POR_DEFECTO) cfg[k] = CONFIG_POR_DEFECTO[k];
  store.leer('Config').forEach(function (f) {
    if (f.clave in cfg && f.valor !== '' && !isNaN(aNumero(f.valor))) cfg[f.clave] = aNumero(f.valor);
  });
  return cfg;
}

/* ---------- búsquedas ---------- */

function buscarCliente(store, id) {
  var c = store.leer('Clientes').filter(function (x) { return String(x.id) === String(id); })[0];
  if (!c) throw new Error('No encontramos tu tarjeta. Regístrate de nuevo con tu teléfono.');
  return c;
}

function conductorPorPin(store, pin) {
  if (contador(store, 'pinFallidos') >= SEGURIDAD.maxPinFallidos) {
    throw new Error('Demasiados intentos con PIN incorrecto. Por seguridad, espera 10 minutos.');
  }
  var p = String(pin == null ? '' : pin).trim();
  var c = store.leer('Conductores').filter(function (x) {
    return p && String(x.pin).trim() === p && String(x.activo).toLowerCase() !== 'no';
  })[0];
  if (!c) { sumar(store, 'pinFallidos'); throw new Error('PIN incorrecto o conductor inactivo.'); }
  return c;
}

function esAdmin(c) { return String(c.rol).trim().toLowerCase() === 'admin'; }

function adminPorPin(store, pin) {
  var c = conductorPorPin(store, pin);
  if (!esAdmin(c)) throw new Error('Solo el administrador puede hacer esto.');
  return c;
}

function viajesDeCliente(store, cfg, clienteId, categoria) {
  return store.leer('Viajes')
    .filter(function (v) {
      return v.estado === 'usado' && String(v.clienteId) === String(clienteId) &&
             (!categoria || categoriaDeViaje(cfg, v) === categoria);
    })
    .sort(function (a, b) { return aFechaMs(a.usado) - aFechaMs(b.usado); });
}

function estadoCiclo(cfg, viajes) {
  var total = viajes.length, enCiclo = total % cfg.viajesPorCiclo;
  return { total: total, ciclo: Math.floor(total / cfg.viajesPorCiclo) + 1,
           previos: enCiclo ? viajes.slice(-enCiclo) : [] };
}

function resumenViaje(v, cfg) {
  return { categoria: categoriaDeViaje(cfg, v), fecha: v.usado, km: aNumero(v.km), monto: aNumero(v.monto), cobrar: aNumero(v.cobrar),
           numero: aNumero(v.numeroEnCiclo), ciclo: aNumero(v.ciclo), tipo: v.tipo, detalle: v.detalle };
}

/* ---------- acciones ---------- */

function accRegistrar(store, cfg, d) {
  var nombre = String(d.nombre || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  var tel = soloDigitos(d.telefono);
  if (nombre.length < 2) throw new Error('Escribe tu nombre.');
  if (tel.length < 7 || tel.length > 15) throw new Error('Escribe un teléfono válido.');

  var existente = store.leer('Clientes').filter(function (c) { return soloDigitos(c.telefono) === tel; })[0];
  if (existente) {
    // Para recuperar una tarjeta hay que saber el teléfono Y el nombre con que se registró
    if (contador(store, 'recuperaFallidos') >= SEGURIDAD.maxRecuperaFallidos) {
      throw new Error('Demasiados intentos. Espera unos minutos o pide ayuda al conductor.');
    }
    if (normalizarNombre(existente.nombre) !== normalizarNombre(nombre)) {
      sumar(store, 'recuperaFallidos');
      throw new Error('Ese teléfono ya tiene una tarjeta. Escribe tu nombre como lo registraste para recuperarla.');
    }
    return { clienteId: String(existente.id), nombre: existente.nombre, recuperado: true };
  }

  if (contador(store, 'registros') >= SEGURIDAD.maxRegistros) {
    throw new Error('Hay muchos registros en este momento. Intenta de nuevo en unos minutos.');
  }
  sumar(store, 'registros');
  var id = 'CL' + nuevoId(10);
  store.agregar('Clientes', { id: id, nombre: nombre, telefono: tel, registrado: ahoraISO() });
  return { clienteId: id, nombre: nombre, recuperado: false };
}

function accTarjeta(store, cfg, d) {
  var c = buscarCliente(store, d.clienteId);
  var viajes = viajesDeCliente(store, cfg, c.id);
  var tarjetas = CATEGORIAS.map(function (cat) {
    var e = estadoCiclo(cfg, viajes.filter(function (v) { return categoriaDeViaje(cfg, v) === cat; }));
    var maxKm = e.previos.reduce(function (m, v) { return Math.max(m, aNumero(v.km) || 0); }, 0);
    return { categoria: cat, nombre: NOMBRES_CATEGORIA[cat], rango: rangoCategoria(cfg, cat),
             ciclo: e.ciclo, enCiclo: e.previos.length, totalViajes: e.total,
             maxKm: maxKm, topeGratisKm: redondear(maxKm) };
  });
  return {
    cliente: { id: String(c.id), nombre: c.nombre },
    config: cfg,
    tarjetas: tarjetas,
    historial: viajes.slice(-30).reverse().map(function (v) { return resumenViaje(v, cfg); })
  };
}

function accLoginConductor(store, cfg, d) {
  var c = conductorPorPin(store, d.pin);
  return { conductor: { id: String(c.id), nombre: c.nombre, admin: esAdmin(c),
                        pinDebil: String(c.pin).length < SEGURIDAD.largoMinPin }, config: cfg };
}

function accListarConductores(store, cfg, d) {
  adminPorPin(store, d.pin);
  return { conductores: store.leer('Conductores').map(function (c) {
    return { id: String(c.id), nombre: c.nombre, pin: String(c.pin), activo: String(c.activo).toLowerCase() !== 'no', admin: esAdmin(c) };
  }) };
}

/* Alta (sin d.id) o edición (con d.id) de un conductor. Solo admin. */
function accGuardarConductor(store, cfg, d) {
  var admin = adminPorPin(store, d.pin);
  var lista = store.leer('Conductores');
  var actual = d.id ? lista.filter(function (c) { return String(c.id) === String(d.id); })[0] : null;
  if (d.id && !actual) throw new Error('Conductor no encontrado.');

  var nombre = d.nombre != null ? String(d.nombre).trim().slice(0, 60) : (actual && actual.nombre);
  var pinNuevo = d.pinNuevo != null ? soloDigitos(d.pinNuevo) : (actual && String(actual.pin));
  if (!nombre || nombre.length < 2) throw new Error('Escribe el nombre del conductor.');
  if (!pinNuevo) throw new Error('Escribe un PIN.');
  if (d.pinNuevo != null && pinNuevo.length < SEGURIDAD.largoMinPin) {
    throw new Error('El PIN debe tener al menos ' + SEGURIDAD.largoMinPin + ' números.');
  }
  var repetido = lista.some(function (c) { return String(c.pin) === pinNuevo && (!actual || c.id !== actual.id); });
  if (repetido) throw new Error('Ese PIN ya lo usa otro conductor. Elige otro.');

  var activo = d.activo != null ? (d.activo ? 'si' : 'no') : (actual ? actual.activo : 'si');
  var rol = d.admin != null ? (d.admin ? 'admin' : 'conductor') : (actual ? actual.rol : 'conductor');
  if (actual && String(actual.id) === String(admin.id) && (activo === 'no' || rol !== 'admin')) {
    throw new Error('No puedes desactivarte ni quitarte el rol de administrador a ti mismo.');
  }

  if (actual) {
    actual.nombre = nombre; actual.pin = pinNuevo; actual.activo = activo; actual.rol = rol;
    store.actualizar('Conductores', actual);
  } else {
    store.agregar('Conductores', { id: 'C' + nuevoId(5), nombre: nombre, pin: pinNuevo, activo: activo, rol: rol });
  }
  return accListarConductores(store, cfg, d);
}

function accCrearViaje(store, cfg, d) {
  var cond = conductorPorPin(store, d.pin);
  var km = aNumero(d.km), monto = aNumero(d.monto);
  if (!(km > 0)) throw new Error('Escribe los kilómetros del viaje.');
  if (!(monto >= 0) || String(d.monto).trim() === '') throw new Error('Escribe el monto del viaje.');
  if (km > 2000 || monto > 1000000) throw new Error('Revisa los kilómetros y el monto.');
  var token = nuevoId(16);
  store.agregar('Viajes', { token: token, creado: ahoraISO(), conductorId: String(cond.id),
                            km: km, monto: monto, estado: 'pendiente' });
  return { token: token, minutosValidez: cfg.minutosValidezQR };
}

function accReclamarViaje(store, cfg, d) {
  var c = buscarCliente(store, d.clienteId);
  var v = store.leer('Viajes').filter(function (x) { return String(x.token) === String(d.token); })[0];
  if (!v) throw new Error('Este código de viaje no es válido.');

  if (v.estado === 'usado') {
    if (String(v.clienteId) !== String(c.id)) throw new Error('Este viaje ya lo registró otra persona.');
    var r0 = resumenViaje(v, cfg); r0.yaRegistrado = true;
    return { resultado: r0, tarjeta: accTarjeta(store, cfg, { clienteId: c.id }) };
  }
  if (Date.now() - aFechaMs(v.creado) > cfg.minutosValidezQR * 60000) {
    throw new Error('Este código ya venció. Pide al conductor uno nuevo.');
  }

  var km = aNumero(v.km), monto = aNumero(v.monto);
  var cat = categoriaDeKm(cfg, km);
  var e = estadoCiclo(cfg, viajesDeCliente(store, cfg, c.id, cat));
  var b = calcularBeneficio(cfg, e.previos, km, monto);

  v.estado = 'usado';
  v.clienteId = String(c.id);
  v.usado = ahoraISO();
  v.ciclo = e.ciclo;
  v.numeroEnCiclo = b.numero;
  v.tipo = b.tipo;
  v.detalle = b.detalle;
  v.cobrar = b.cobrar;
  v.categoria = cat;
  store.actualizar('Viajes', v);

  return { resultado: resumenViaje(v, cfg), tarjeta: accTarjeta(store, cfg, { clienteId: c.id }) };
}

function accEstadoViaje(store, cfg, d) {
  conductorPorPin(store, d.pin);
  var v = store.leer('Viajes').filter(function (x) { return String(x.token) === String(d.token); })[0];
  if (!v) throw new Error('Viaje no encontrado.');
  var estado = v.estado;
  if (estado === 'pendiente' && Date.now() - aFechaMs(v.creado) > cfg.minutosValidezQR * 60000) estado = 'vencido';
  var r = { estado: estado, km: aNumero(v.km), monto: aNumero(v.monto) };
  if (estado === 'usado') {
    var c = store.leer('Clientes').filter(function (x) { return String(x.id) === String(v.clienteId); })[0];
    r.clienteNombre = c ? c.nombre : '';
    r.numero = aNumero(v.numeroEnCiclo);
    r.detalle = v.detalle;
    r.tipo = v.tipo;
    r.cobrar = aNumero(v.cobrar);
    r.categoria = categoriaDeViaje(cfg, v);
  }
  return r;
}

function accUltimosViajes(store, cfg, d) {
  var cond = conductorPorPin(store, d.pin);
  var todos = esAdmin(cond); // el administrador ve los viajes de todos los conductores
  var nombres = {}, conductores = {};
  store.leer('Clientes').forEach(function (c) { nombres[String(c.id)] = c.nombre; });
  store.leer('Conductores').forEach(function (c) { conductores[String(c.id)] = c.nombre; });
  var lista = store.leer('Viajes')
    .filter(function (v) { return v.estado === 'usado' && (todos || String(v.conductorId) === String(cond.id)); })
    .sort(function (a, b) { return aFechaMs(b.usado) - aFechaMs(a.usado); })
    .slice(0, 30)
    .map(function (v) {
      var r = resumenViaje(v, cfg);
      r.clienteNombre = nombres[String(v.clienteId)] || '';
      r.conductorNombre = conductores[String(v.conductorId)] || '';
      return r;
    });
  return { viajes: lista, todos: todos };
}

// Permite probar el núcleo con Node (no afecta al navegador ni a Apps Script)
if (typeof module !== 'undefined') {
  module.exports = { procesar: procesar, categoriaDeKm: categoriaDeKm, calcularBeneficio: calcularBeneficio, TABLAS: TABLAS, CONFIG_POR_DEFECTO: CONFIG_POR_DEFECTO };
}
