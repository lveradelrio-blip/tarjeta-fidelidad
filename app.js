/* ================= CONFIGURACIÓN ================= */
// Pega aquí la URL de tu "App web" de Google Apps Script (termina en /exec).
// Si la dejas vacía, la app funciona en MODO DEMO (datos solo en este navegador).
var API_URL = 'https://script.google.com/macros/s/AKfycbx0F2xCiwfdJOvfJD9iXZBo838-iZNGzdQVap84a2FdCgZFD_4aeQBLT_2_WBz8_01IRA/exec';
var NOMBRE_NEGOCIO = 'Viajes Privados';
var MONEDA = '$';
/* ================================================= */

var MODO_DEMO = !API_URL;

function api(accion, datos) {
  var cuerpo = Object.assign({ accion: accion }, datos || {});
  if (MODO_DEMO) {
    return new Promise(function (ok, falla) {
      setTimeout(function () {
        try { ok(JSON.parse(JSON.stringify(procesar(storeDemo(), accion, cuerpo)))); }
        catch (e) { falla(e); }
      }, 200);
    });
  }
  // text/plain evita el "preflight" CORS, así Apps Script responde sin problemas
  return fetch(API_URL, { method: 'POST', body: JSON.stringify(cuerpo) })
    .catch(function () { throw new Error('Sin conexión. Revisa tu internet e intenta de nuevo.'); })
    .then(function (r) { return r.json(); })
    .then(function (j) { if (j.error) throw new Error(j.error); return j; });
}

/* Base de datos de prueba guardada en el navegador (solo modo demo) */
function storeDemo() {
  var CLAVE = 'fidelidad_demo_db2';
  var db = JSON.parse(localStorage.getItem(CLAVE) || 'null') || {
    Clientes: [], Viajes: [], Config: [],
    Conductores: [{ id: 'C1', nombre: 'Administrador demo', pin: '1234', activo: 'si', rol: 'admin' }]
  };
  function limpio(t, o) { var c = {}; TABLAS[t].forEach(function (k) { c[k] = o[k] == null ? '' : o[k]; }); return c; }
  function guardar() { localStorage.setItem(CLAVE, JSON.stringify(db)); }
  return {
    leer: function (t) { return db[t].map(function (f, i) { return Object.assign({ _fila: i }, f); }); },
    agregar: function (t, o) { db[t].push(limpio(t, o)); guardar(); },
    actualizar: function (t, o) { db[t][o._fila] = limpio(t, o); guardar(); }
  };
}

/* ---------- utilidades de interfaz ---------- */
function $(s) { return document.querySelector(s); }
function mostrar(s) { $(s).classList.remove('oculto'); }
function ocultar(s) { $(s).classList.add('oculto'); }
function esc(t) { var d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; }
function dinero(n) {
  return MONEDA + Number(n || 0).toLocaleString('es', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
function fechaCorta(v) {
  var d = new Date(v); if (isNaN(d)) return '';
  return d.toLocaleDateString('es', { day: '2-digit', month: 'short' }) + ' ' +
         d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}
function mostrarError(msg) {
  var e = $('#error'); e.textContent = msg; e.classList.remove('oculto');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function limpiarError() { ocultar('#error'); }

function pintarQR(elemento, texto) {
  var qr = qrcode(0, 'M');
  qr.addData(texto); qr.make();
  elemento.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

document.addEventListener('DOMContentLoaded', function () {
  document.querySelectorAll('.nombre-negocio').forEach(function (n) { n.textContent = NOMBRE_NEGOCIO; });
  if (MODO_DEMO) {
    var b = document.createElement('div');
    b.className = 'banner-demo';
    b.textContent = 'MODO DEMO · los datos se guardan solo en este navegador';
    document.body.prepend(b);
  }
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
});
