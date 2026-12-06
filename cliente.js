(function () {
  var CLAVE_CLIENTE = 'fidelidad_cliente';
  var token = new URLSearchParams(location.search).get('t');
  var clienteId = localStorage.getItem(CLAVE_CLIENTE);

  function quitarTokenDeURL() {
    token = null;
    history.replaceState(null, '', location.pathname);
  }

  function pedirRegistro() {
    localStorage.removeItem(CLAVE_CLIENTE);
    clienteId = null;
    ocultar('#cargando'); ocultar('#tarjeta'); ocultar('#resultado');
    mostrar('#registro');
  }

  function manejarError(e) {
    ocultar('#cargando');
    if (/No encontramos tu tarjeta/.test(e.message)) { pedirRegistro(); mostrarError(e.message); return; }
    mostrarError(e.message);
  }

  function inicio() {
    if (!clienteId) return pedirRegistro();
    if (token) return reclamar();
    cargarTarjeta();
  }

  function cargarTarjeta() {
    api('cliente', { clienteId: clienteId }).then(pintarTarjeta).catch(manejarError);
  }

  function reclamar() {
    api('reclamarViaje', { clienteId: clienteId, token: token })
      .then(function (r) { quitarTokenDeURL(); pintarResultado(r.resultado); pintarTarjeta(r.tarjeta); })
      .catch(function (e) {
        if (!/No encontramos tu tarjeta/.test(e.message)) { quitarTokenDeURL(); cargarTarjeta(); }
        manejarError(e);
      });
  }

  $('#formRegistro').addEventListener('submit', function (ev) {
    ev.preventDefault();
    limpiarError();
    var f = ev.target, boton = f.querySelector('button');
    boton.disabled = true; boton.textContent = 'Creando…';
    api('registrar', { nombre: f.nombre.value, telefono: f.telefono.value })
      .then(function (r) {
        clienteId = r.clienteId;
        localStorage.setItem(CLAVE_CLIENTE, clienteId);
        ocultar('#registro'); mostrar('#cargando');
        inicio();
      })
      .catch(function (e) { mostrarError(e.message); })
      .then(function () { boton.disabled = false; boton.textContent = 'Crear mi tarjeta'; });
  });

  $('#salir').addEventListener('click', function (ev) {
    ev.preventDefault();
    if (confirm('¿Salir de esta tarjeta? Podrás recuperarla con tu teléfono.')) pedirRegistro();
  });

  function pintarResultado(r) {
    var hubo = r.cobrar !== r.monto;
    $('#resultado').innerHTML =
      '<div class="icono">' + (r.tipo === 'gratis' ? '🎉' : '✅') + '</div>' +
      '<h2>' + (r.yaRegistrado ? 'Este viaje ya estaba en tu tarjeta' : '¡Viaje registrado!') + '</h2>' +
      '<p class="suave" style="margin:4px 0">Viaje ' + r.numero + ' · ' + r.km + ' km</p>' +
      '<span class="beneficio ' + (r.tipo === 'normal' ? 'normal' : '') + '">' + esc(r.detalle) + '</span>' +
      '<p class="suave chico" style="margin:12px 0 0">Total a pagar</p>' +
      (hubo ? '<div class="tachado">' + dinero(r.monto) + '</div>' : '') +
      '<div class="monto-grande">' + dinero(r.cobrar) + '</div>';
    mostrar('#resultado');
  }

  function pintarTarjeta(t) {
    var cfg = t.config, N = cfg.viajesPorCiclo, D = cfg.viajeDescuento;
    ocultar('#cargando'); ocultar('#registro'); mostrar('#tarjeta');
    $('#nombre').textContent = t.cliente.nombre;
    $('#cicloTxt').textContent = 'Ciclo ' + t.ciclo;

    var html = '';
    for (var i = 1; i <= N; i++) {
      var clases = ['sello'], txt = '';
      if (i === D || i === N) clases.push('premio');
      if (i <= t.enCiclo) { clases.push('lleno'); txt = '✓'; }
      else { txt = i === D ? cfg.pctDescuento + '%' : i === N ? 'GRATIS' : i; }
      if (i === t.enCiclo + 1) clases.push('proximo');
      html += '<div class="' + clases.join(' ') + '">' + txt + '</div>';
    }
    $('#sellos').innerHTML = html;

    var prox = t.enCiclo + 1, msg;
    if (prox === N) msg = '🎉 ¡Tu próximo viaje es GRATIS!';
    else if (prox === D) msg = '🎉 ¡Tu próximo viaje tiene ' + cfg.pctDescuento + '% de descuento!';
    else if (prox < D) msg = 'Faltan ' + (D - t.enCiclo) + ' viajes para tu ' + cfg.pctDescuento + '% de descuento';
    else msg = 'Faltan ' + (N - t.enCiclo) + ' viajes para tu viaje GRATIS';
    $('#siguiente').textContent = msg;

    $('#infoGratis').textContent = t.enCiclo > 0
      ? 'Tu viaje más largo de este ciclo: ' + t.maxKm + ' km. Tu viaje gratis cubrirá hasta ' +
        t.topeGratisKm + ' km (+' + cfg.margenGratisPct + '%).'
      : 'Tu viaje gratis cubrirá hasta tu viaje más largo del ciclo + ' + cfg.margenGratisPct + '%.';

    $('#reglasTxt').textContent = 'El viaje ' + D + ' tiene ' + cfg.pctDescuento + '% de descuento y el viaje ' + N +
      ' es gratis hasta los km de tu viaje más largo del ciclo + ' + cfg.margenGratisPct +
      '% (si te pasas, solo pagas los km extra). Luego empieza un ciclo nuevo.';

    $('#historial').innerHTML = t.historial.length ? t.historial.map(function (v) {
      return '<li><div><b>Viaje ' + v.numero + '</b> <span class="det">· ciclo ' + v.ciclo + '</span>' +
        '<div class="det">' + fechaCorta(v.fecha) + ' · ' + v.km + ' km</div></div>' +
        '<div class="der"><b>' + dinero(v.cobrar) + '</b><div class="det">' + esc(v.detalle) + '</div></div></li>';
    }).join('') : '<li class="suave">Aún no tienes viajes. ¡Escanea el QR al terminar tu primer viaje!</li>';
  }

  inicio();
})();
