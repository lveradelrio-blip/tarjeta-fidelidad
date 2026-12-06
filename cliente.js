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
      .then(function (r) { quitarTokenDeURL(); pintarResultado(r.resultado); pintarTarjeta(r.tarjeta, r.resultado.categoria); })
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
      '<p class="suave" style="margin:4px 0">' + esc(nombreCat(r.categoria)) + ' · viaje ' + r.numero + ' · ' + r.km + ' km</p>' +
      '<span class="beneficio ' + (r.tipo === 'normal' ? 'normal' : '') + '">' + esc(r.detalle) + '</span>' +
      '<p class="suave chico" style="margin:12px 0 0">Total a pagar</p>' +
      (hubo ? '<div class="tachado">' + dinero(r.monto) + '</div>' : '') +
      '<div class="monto-grande">' + dinero(r.cobrar) + '</div>';
    mostrar('#resultado');
  }

  var NOMBRES = { corto: 'Viajes cortos', mediano: 'Viajes medianos', largo: 'Viajes largos' };
  function nombreCat(c) { return NOMBRES[c] || 'Viaje'; }

  function htmlTarjeta(cfg, t, resaltar) {
    var N = cfg.viajesPorCiclo, D = cfg.viajeDescuento, sellos = '';
    for (var i = 1; i <= N; i++) {
      var clases = ['sello'], txt = '';
      if (i === D || i === N) clases.push('premio');
      if (i <= t.enCiclo) { clases.push('lleno'); txt = '✓'; }
      else { txt = i === D ? cfg.pctDescuento + '%' : i === N ? 'GRATIS' : i; }
      if (i === t.enCiclo + 1) clases.push('proximo');
      sellos += '<div class="' + clases.join(' ') + '">' + txt + '</div>';
    }
    var prox = t.enCiclo + 1, msg;
    if (prox === N) msg = '🎉 ¡Tu próximo viaje ' + t.categoria + ' es GRATIS!';
    else if (prox === D) msg = '🎉 ¡Tu próximo viaje ' + t.categoria + ' tiene ' + cfg.pctDescuento + '% de descuento!';
    else if (prox < D) msg = 'Faltan ' + (D - t.enCiclo) + ' para tu ' + cfg.pctDescuento + '% de descuento';
    else msg = 'Faltan ' + (N - t.enCiclo) + ' para tu viaje GRATIS';
    var info = t.enCiclo > 0
      ? 'Tu viaje más largo de este ciclo: ' + t.maxKm + ' km. Tu viaje gratis cubrirá hasta ' + t.topeGratisKm + ' km.'
      : 'Tu viaje gratis cubrirá hasta los km de tu viaje más largo del ciclo.';
    return '<div class="tarjeta tarjeta-principal cat-' + t.categoria + (resaltar ? ' recien' : '') + '">' +
      '<div class="fila-entre"><div><h2>' + esc(t.nombre) + '</h2>' +
      '<p class="suave chico" style="margin:2px 0 0">' + esc(t.rango) + '</p></div>' +
      '<span class="etiqueta">Ciclo ' + t.ciclo + '</span></div>' +
      '<div class="sellos">' + sellos + '</div>' +
      '<p class="siguiente">' + msg + '</p>' +
      '<p class="suave chico" style="margin:0">' + info + '</p></div>';
  }

  function pintarTarjeta(t, categoriaReciente) {
    var cfg = t.config, N = cfg.viajesPorCiclo, D = cfg.viajeDescuento;
    ocultar('#cargando'); ocultar('#registro'); mostrar('#tarjeta');
    $('#nombre').textContent = t.cliente.nombre;
    $('#tarjetas').innerHTML = t.tarjetas.map(function (x) {
      return htmlTarjeta(cfg, x, x.categoria === categoriaReciente);
    }).join('');

    $('#reglasTxt').textContent = 'Tienes 3 tarjetas: viajes cortos (' + t.tarjetas[0].rango + '), medianos (' +
      t.tarjetas[1].rango + ') y largos (' + t.tarjetas[2].rango + '). Cada viaje suma automáticamente en la tarjeta que ' +
      'le toca según sus km. En cada tarjeta, el viaje ' + D + ' tiene ' + cfg.pctDescuento + '% de descuento y el viaje ' + N +
      ' es gratis hasta los km de tu viaje más largo de ese ciclo (si te pasas, solo pagas los km extra). Luego esa tarjeta empieza un ciclo nuevo.';

    $('#historial').innerHTML = t.historial.length ? t.historial.map(function (v) {
      return '<li><div><b>' + esc(nombreCat(v.categoria)) + '</b> <span class="det">· viaje ' + v.numero + ' · ciclo ' + v.ciclo + '</span>' +
        '<div class="det">' + fechaCorta(v.fecha) + ' · ' + v.km + ' km</div></div>' +
        '<div class="der"><b>' + dinero(v.cobrar) + '</b><div class="det">' + esc(v.detalle) + '</div></div></li>';
    }).join('') : '<li class="suave">Aún no tienes viajes. ¡Escanea el QR al terminar tu primer viaje!</li>';
  }

  inicio();
})();
