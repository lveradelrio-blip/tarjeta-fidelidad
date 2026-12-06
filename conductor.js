(function () {
  var CLAVE_PIN = 'fidelidad_pin';
  var pin = localStorage.getItem(CLAVE_PIN);
  var sondeo = null, reloj = null, tokenActual = null, miId = null;
  var urlCliente = new URL('index.html', location.href).href;
  var urlConductor = new URL('conductor.html', location.href).href;

  function inicio() {
    if (!pin) return mostrar('#login');
    api('loginConductor', { pin: pin })
      .then(function (r) {
        miId = r.conductor.id;
        $('#nombreCond').textContent = r.conductor.nombre + (r.conductor.admin ? ' (admin)' : '');
        ocultar('#login'); mostrar('#panel');
        pintarQR($('#qrRegistro'), urlCliente);
        $('#tabConductores').classList.toggle('oculto', !r.conductor.admin);
        if (r.conductor.pinDebil) {
          mostrarError('⚠️ Tu PIN es muy corto. ' + (r.conductor.admin
            ? 'Ve a la pestaña Conductores y pulsa "Cambiar PIN" (mínimo 6 números).'
            : 'Pide al administrador que te asigne uno de 6 números.'));
        }
        $('#tituloHistorial').textContent = r.conductor.admin ? 'Últimos viajes (todos los conductores)' : 'Mis últimos viajes';
        if (r.conductor.admin) {
          pintarQR($('#qrConductor'), urlConductor);
          $('#linkConductor').textContent = urlConductor;
          $('#linkConductor').href = urlConductor;
        }
        cargarHistorial();
      })
      .catch(function (e) { localStorage.removeItem(CLAVE_PIN); pin = null; mostrar('#login'); mostrarError(e.message); });
  }

  $('#formLogin').addEventListener('submit', function (ev) {
    ev.preventDefault(); limpiarError();
    pin = ev.target.pin.value.trim();
    localStorage.setItem(CLAVE_PIN, pin);
    inicio();
  });

  $('#salir').addEventListener('click', function (ev) {
    ev.preventDefault(); detener();
    localStorage.removeItem(CLAVE_PIN); pin = null;
    ocultar('#panel'); mostrar('#login');
  });

  // Pestañas
  document.querySelectorAll('.pestanas button').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.pestanas button').forEach(function (x) { x.classList.toggle('activa', x === b); });
      ['viaje', 'registro', 'historial', 'conductores'].forEach(function (p) {
        $('#p-' + p).classList.toggle('oculto', p !== b.dataset.p);
      });
      if (b.dataset.p === 'historial') cargarHistorial();
      if (b.dataset.p === 'conductores') cargarConductores();
    });
  });

  // Nuevo viaje
  $('#formViaje').addEventListener('submit', function (ev) {
    ev.preventDefault(); limpiarError();
    var f = ev.target, boton = f.querySelector('button');
    boton.disabled = true;
    api('crearViaje', { pin: pin, km: f.km.value, monto: f.monto.value })
      .then(function (r) {
        tokenActual = r.token;
        var url = urlCliente + '?t=' + encodeURIComponent(r.token);
        $('#esperaDatos').textContent = f.km.value + ' km · ' + dinero(f.monto.value);
        pintarQR($('#qrViaje'), url);
        $('#linkSimular').href = url;
        $('#simular').classList.toggle('oculto', !MODO_DEMO);
        ocultar('#formViajeBox'); ocultar('#cobroBox'); mostrar('#esperaBox');
        esperar(r.minutosValidez);
      })
      .catch(function (e) { mostrarError(e.message); })
      .then(function () { boton.disabled = false; });
  });

  function esperar(minutos) {
    detener();
    var fin = Date.now() + minutos * 60000;
    reloj = setInterval(function () {
      var s = Math.max(0, Math.round((fin - Date.now()) / 1000));
      $('#cuenta').textContent = '(' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ')';
    }, 1000);
    var ocupado = false;
    sondeo = setInterval(function () {
      if (ocupado) return; ocupado = true;
      api('estadoViaje', { pin: pin, token: tokenActual })
        .then(function (r) {
          if (r.estado === 'usado') { detener(); mostrarCobro(r); }
          else if (r.estado === 'vencido') { detener(); volverAlFormulario(); mostrarError('El QR venció sin ser escaneado. Genera uno nuevo.'); }
        })
        .catch(function () { /* reintenta en el siguiente ciclo */ })
        .then(function () { ocupado = false; });
    }, 2500);
  }

  function detener() { clearInterval(sondeo); clearInterval(reloj); sondeo = reloj = null; }

  function volverAlFormulario() {
    detener();
    ocultar('#esperaBox'); ocultar('#cobroBox'); mostrar('#formViajeBox');
    $('#formViaje').reset();
  }

  $('#cancelar').addEventListener('click', volverAlFormulario);

  function mostrarCobro(r) {
    var b = $('#cobroBox');
    b.innerHTML =
      '<div style="font-size:40px">' + (r.tipo === 'normal' ? '✅' : '🎉') + '</div>' +
      '<h2>' + esc(r.clienteNombre) + '</h2>' +
      '<p class="suave" style="margin:4px 0">Tarjeta ' + esc(r.categoria || '') + ' · viaje ' + r.numero + ' · ' + r.km + ' km</p>' +
      '<span class="beneficio ' + (r.tipo === 'normal' ? 'normal' : '') + '">' + esc(r.detalle) + '</span>' +
      '<div class="cobrar-box"><div class="chico" style="opacity:.75">COBRAR</div>' +
      '<div class="monto-grande">' + dinero(r.cobrar) + '</div>' +
      (r.cobrar !== r.monto ? '<div class="chico" style="opacity:.75">Tarifa original ' + dinero(r.monto) + '</div>' : '') +
      '</div><button class="boton" id="otro">Nuevo viaje</button>';
    ocultar('#esperaBox'); mostrar('#cobroBox');
    $('#otro').addEventListener('click', volverAlFormulario);
    cargarHistorial();
  }

  function cargarHistorial() {
    api('ultimosViajes', { pin: pin }).then(function (r) {
      $('#listaViajes').innerHTML = r.viajes.length ? r.viajes.map(function (v) {
        return '<li><div><b>' + esc(v.clienteNombre) + '</b><div class="det">' + fechaCorta(v.fecha) +
          ' · ' + esc(v.categoria) + ' · viaje ' + v.numero + ' · ' + v.km + ' km' +
          (r.todos ? ' · ' + esc(v.conductorNombre) : '') + '</div></div>' +
          '<div class="der"><b>' + dinero(v.cobrar) + '</b><div class="det">' + esc(v.detalle) + '</div></div></li>';
      }).join('') : '<li class="suave">Todavía no hay viajes registrados.</li>';
    }).catch(function () {});
  }

  /* ---------- Conductores (solo admin) ---------- */
  function pintarConductores(r) {
    $('#listaConductores').innerHTML = r.conductores.map(function (c) {
      return '<li class="' + (c.activo ? '' : 'inactivo') + '"><div><b>' + esc(c.nombre) + '</b>' +
        (c.admin ? ' <span class="det">· admin</span>' : '') +
        '<div class="det">PIN ' + esc(c.pin) + (c.activo ? '' : ' · DESACTIVADO') + '</div></div>' +
        '<div class="der"><button class="mini" data-id="' + esc(c.id) + '" data-acc="pin">Cambiar PIN</button><br>' +
        '<button class="mini" data-id="' + esc(c.id) + '" data-acc="activo" data-valor="' + (c.activo ? '0' : '1') + '">' +
        (c.activo ? 'Desactivar' : 'Activar') + '</button></div></li>';
    }).join('');
  }

  function cargarConductores() {
    api('listarConductores', { pin: pin }).then(pintarConductores).catch(function (e) { mostrarError(e.message); });
  }

  function guardar(datos) {
    limpiarError();
    return api('guardarConductor', Object.assign({ pin: pin }, datos))
      .then(pintarConductores)
      .catch(function (e) { mostrarError(e.message); throw e; });
  }

  $('#pinAzar').addEventListener('click', function () {
    $('#formConductor').pinNuevo.value = String(Math.floor(100000 + Math.random() * 900000));
  });

  $('#formConductor').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var f = ev.target;
    guardar({ nombre: f.nombre.value, pinNuevo: f.pinNuevo.value, admin: f.admin.checked })
      .then(function () { f.reset(); }).catch(function () {});
  });

  $('#listaConductores').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.acc === 'activo') guardar({ id: b.dataset.id, activo: b.dataset.valor === '1' }).catch(function () {});
    if (b.dataset.acc === 'pin') {
      var nuevo = prompt('Nuevo PIN (mínimo 6 números):');
      if (nuevo) guardar({ id: b.dataset.id, pinNuevo: nuevo }).then(function () {
        if (b.dataset.id === miId) { pin = nuevo.replace(/\D/g, ''); localStorage.setItem(CLAVE_PIN, pin); }
      }).catch(function () {});
    }
  });

  inicio();
})();
