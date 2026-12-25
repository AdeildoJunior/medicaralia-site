/* Mapas da Medicaralia: pinos numerados, lista sincronizada e tela ampliada.
   Mesmo comportamento dos mapas da SoproLife, com a identidade da Medicaralia.
   Posição sempre aproximada, por bairro. */
(function (M) {
  'use strict';
  var esc = M.esc;
  var calmo = window.matchMedia('(prefers-reduced-motion: reduce)');

  M.rotaURL = function (p) {
    return 'https://www.google.com/maps/dir/?api=1&destination=' +
      encodeURIComponent(p.bairro + ', ' + p.cidade + ' - ' + p.estado);
  };
  function comPonto(lista) {
    return (lista || []).filter(function (p) { return typeof p.lat === 'number' && typeof p.lng === 'number'; });
  }
  function perfilURL(p, op) { return op.perfil ? op.perfil(p) : M.url('profissional/?p=' + encodeURIComponent(p.slug)); }

  M.pinIcon = function (ativo, n) {
    return window.L.divIcon({
      className: 'mk-pin' + (ativo ? ' is-active' : ''),
      html: '<span class="mk-pin-gota"><span>' + (n || '') + '</span></span>',
      iconSize: [44, 48], iconAnchor: [22, 44], popupAnchor: [0, -38]
    });
  };

  function popup(p, op) {
    return '<div class="mk-pop"><span class="mk-pop-esp">' + esc(p.especialidade) + '</span>' +
      '<strong>' + esc(p.nome) + '</strong><p>' + esc(p.bairro) + ', ' + esc(p.cidade) + '/' + esc(p.estado) +
      (op.ficticio ? '<br><em>Perfil fictício</em>' : '') + '</p>' +
      '<div class="mk-pop-acoes"><a href="' + esc(perfilURL(p, op)) + '">Ver perfil</a>' +
      '<a href="' + esc(M.rotaURL(p)) + '" target="_blank" rel="noopener">Rota até o bairro ↗</a></div></div>';
  }

  /* op: { mini, ficticio, perfil(p), aoClicar(p), padding } */
  M.montarMapa = function (node, lista, op) {
    op = op || {};
    if (!node || !window.L) return null;
    var pontos = comPonto(lista), ativo = null;
    node.classList.add('mk-mapa');
    var mapa = window.L.map(node, {
      zoomControl: !op.mini, attributionControl: true, scrollWheelZoom: !!op.amplo,
      dragging: !op.mini, touchZoom: !op.mini, doubleClickZoom: !op.mini, boxZoom: !op.mini
    });
    M.criarTiles(mapa).on('tileerror', function () { node.classList.add('sem-fundo'); });

    var marcadores = pontos.map(function (p, i) {
      var m = window.L.marker([p.lat, p.lng], { icon: M.pinIcon(false, i + 1), title: p.nome, alt: p.nome, riseOnHover: true }).addTo(mapa);
      m.bindPopup(popup(p, op), { maxWidth: 260, minWidth: 190, autoPanPadding: [20, 24] });
      m.on('click', function () {
        selecionar(p.slug, false);
        m.openPopup();
        if (op.aoClicar) op.aoClicar(p);
      });
      return { marker: m, prof: p, n: i + 1 };
    });
    function enquadrar(animar) {
      if (!pontos.length) return mapa.setView([-15.78, -47.93], 4);
      var a = marcadores.filter(function (m) { return m.prof.slug === ativo; })[0];
      if (a) return mapa.setView(a.marker.getLatLng(), 13, { animate: !!animar && !calmo.matches });
      if (pontos.length === 1) return mapa.setView([pontos[0].lat, pontos[0].lng], 14);
      mapa.fitBounds(pontos.map(function (p) { return [p.lat, p.lng]; }), {
        paddingTopLeft: [44, 56], paddingBottomRight: [44, op.mini ? 84 : 40], maxZoom: 13, animate: false
      });
    }
    function selecionar(slug, centralizar) {
      ativo = slug || null;
      marcadores.forEach(function (m) {
        var sim = m.prof.slug === ativo;
        m.marker.setIcon(M.pinIcon(sim, m.n));
        m.marker.setZIndexOffset(sim ? 500 : 0);
      });
      if (centralizar) { mapa.closePopup(); enquadrar(true); }
    }
    enquadrar();
    if (window.ResizeObserver) {
      new ResizeObserver(function () {
        if (!node.isConnected || !node.getClientRects().length || !node._leaflet_id) return;
        mapa.invalidateSize({ pan: false });
      }).observe(node);
    }
    return { mapa: mapa, marcadores: marcadores, selecionar: selecionar, enquadrar: enquadrar };
  };

  /* Tela ampliada: lista à esquerda, mapa à direita. */
  var dlg;
  M.mapaAmplo = function (lista, op) {
    op = op || {};
    var pontos = comPonto(lista), inst = null;
    if (dlg) dlg.remove();
    dlg = document.createElement('dialog');
    dlg.className = 'mk-amplo';
    dlg.setAttribute('aria-labelledby', 'mk-amplo-titulo');
    dlg.innerHTML = '<header><h2 id="mk-amplo-titulo">' + esc(op.titulo || 'Encontre quem atende perto de você') + '</h2>' +
      '<button type="button" data-todos>Ver todos</button><button type="button" data-fechar>Fechar</button></header>' +
      '<div class="mk-amplo-corpo"><aside><p>' + (op.ficticio ? 'Perfis fictícios. ' : '') + 'Escolha um nome para ver no mapa. A posição é aproximada, por bairro.</p><ol>' +
      pontos.map(function (p, i) {
        return '<li data-slug="' + esc(p.slug) + '"><button type="button" aria-pressed="false"><span class="n">' + (i + 1) + '</span><span><strong>' +
          esc(p.nome) + '</strong><small>' + esc(p.especialidade) + '<br>' + esc(p.bairro) + ', ' + esc(p.cidade) + '</small></span></button>' +
          '<div class="acoes">' + (op.escolher ? '<button type="button" data-escolher>Ver horários</button>' : '') +
          '<a href="' + esc(perfilURL(p, op)) + '">Ver perfil</a><a href="' + esc(M.rotaURL(p)) + '" target="_blank" rel="noopener">Rota até o bairro ↗</a></div></li>';
      }).join('') + '</ol></aside><div class="mk-amplo-mapa">Carregando mapa…</div></div>';
    document.body.append(dlg);

    function marcar(slug, centralizar) {
      dlg.querySelectorAll('li').forEach(function (li) {
        var sim = li.dataset.slug === slug;
        li.classList.toggle('is-active', sim);
        li.querySelector('button').setAttribute('aria-pressed', String(sim));
        if (sim) li.scrollIntoView({ block: 'nearest' });
      });
      if (inst) inst.selecionar(slug, centralizar);
    }
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg || e.target.closest('[data-fechar]')) return dlg.close();
      if (e.target.closest('[data-todos]')) return marcar(null, true);
      var li = e.target.closest('li');
      if (!li || e.target.closest('a')) return;
      if (e.target.closest('[data-escolher]')) {
        var p = pontos.filter(function (x) { return x.slug === li.dataset.slug; })[0];
        dlg.close();
        return op.escolher(p);
      }
      marcar(li.dataset.slug, true);
    });
    dlg.addEventListener('close', function () {
      document.documentElement.style.overflow = '';
      if (inst) { inst.mapa.remove(); inst = null; }
    });
    document.documentElement.style.overflow = 'hidden';
    dlg.showModal();
    var alvo = dlg.querySelector('.mk-amplo-mapa');
    M.carregarLeaflet().then(function () {
      if (!dlg.open) return;
      alvo.textContent = '';
      inst = M.montarMapa(alvo, pontos, {
        amplo: true, ficticio: op.ficticio, perfil: op.perfil,
        aoClicar: function (p) { marcar(p.slug, false); if (op.aoClicar) op.aoClicar(p); }
      });
      if (op.ativo) marcar(op.ativo, true);
    }).catch(function () { alvo.textContent = 'O mapa não carregou. A lista ao lado continua funcionando.'; });
  };

  /* Carrega só quando o mapa se aproxima da tela. */
  M.aoAparecer = function (node, fn) {
    if (!('IntersectionObserver' in window)) return fn();
    var io = new IntersectionObserver(function (es) {
      if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); fn(); }
    }, { rootMargin: '180px' });
    io.observe(node);
  };
})(window.MK);
