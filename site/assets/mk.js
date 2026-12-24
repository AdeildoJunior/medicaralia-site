/* === Medicaralia — Núcleo JS compartilhado ===
   Sem dependências. Leaflet é carregado sob demanda (padrão herdado do site SoproLife).
*/
(function (global) {
  'use strict';

  var MK = {};

  /* ---------- Raiz do site ----------
     O site pode ser servido na raiz de um domínio (medicaralia.com.br/) ou dentro
     de um subdiretório (usuario.github.io/medicaralia-site/). A raiz é derivada do
     próprio caminho deste script, que vive sempre em <raiz>/assets/mk.js. */
  function descobrirRaiz() {
    var atual = document.currentScript;
    if (!atual) {
      var scripts = document.getElementsByTagName('script');
      for (var i = scripts.length - 1; i >= 0; i--) {
        if (scripts[i].src && scripts[i].src.indexOf('mk.js') !== -1) { atual = scripts[i]; break; }
      }
    }
    if (!atual || !atual.src) return '/';
    var caminho = new URL(atual.src, global.location.href).pathname;
    return caminho.replace(/assets\/mk\.js(\?.*)?$/, '');
  }

  MK.raiz = descobrirRaiz();

  /* Demonstração: só com ?demo=1. Sem o parâmetro, o site lê apenas dados reais. */
  MK.demo = new URLSearchParams(global.location.search).get('demo') === '1';

  function manterDemo(url) {
    if (!MK.demo) return url;
    var u = new URL(url, global.location.href);
    u.searchParams.set('demo', '1');
    return u.pathname + u.search + u.hash;
  }

  /* Monta uma URL interna a partir da raiz do site. */
  MK.url = function (caminho) {
    return manterDemo(MK.raiz + String(caminho || '').replace(/^\//, ''));
  };

  /* ---------- Configuração ---------- */
  MK.config = {
    /* Canais desligados até o titular aprovar um contato oficial. Não preencher
       com número de exemplo: um número inventado pode ser de um terceiro. */
    whatsappPlataforma: '',
    contatoLiberado: false,
    dataBase: MK.raiz + 'data/',
    leafletCSS: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
    leafletJS: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
    // OpenStreetMap padrão: sem chave de API. (O CARTO, usado no site da SoproLife,
    // passou a exigir API key e carimba "API KEY REQUIRED" nos tiles.)
    tileURL: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    tileAttr: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    leafletTimeout: 12000
  };

  /* ---------- Utilitários ---------- */
  MK.qs = function (name, fallback) {
    var v = new URLSearchParams(global.location.search).get(name);
    return v === null || v === '' ? (fallback || '') : v;
  };

  MK.slugify = function (s) {
    return String(s || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  };

  MK.esc = function (s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  MK.plural = function (n, um, muitos) {
    return n + ' ' + (n === 1 ? um : muitos);
  };

  /* ---------- Carregamento de dados ---------- */
  var cache = {};
  MK.loadJSON = function (arquivo) {
    if (cache[arquivo]) return cache[arquivo];
    cache[arquivo] = fetch(MK.config.dataBase + arquivo, { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('Falha ao carregar ' + arquivo + ' (' + r.status + ')');
        return r.json();
      })
      .catch(function (err) {
        console.error('[Medicaralia]', err);
        return null;
      });
    return cache[arquivo];
  };

  /* Totais e cidades saem dos próprios perfis: publicar alguém é editar um arquivo só. */
  MK.carregarBase = function () {
    var pasta = MK.demo ? 'demo/' : '';
    return Promise.all([
      MK.loadJSON(pasta + 'profissionais.json'),
      MK.loadJSON('especialidades.json')
    ]).then(function (r) {
      var profs = ((r[0] && r[0].profissionais) || []).filter(function (p) { return p.ativo !== false; });
      var especialidades = ((r[1] && r[1].especialidades) || []).map(function (e) {
        var n = profs.filter(function (p) { return p.especialidade_slug === e.slug; }).length;
        return { slug: e.slug, nome: e.nome, icone: e.icone, total: n,
                 count: n ? MK.plural(n, 'profissional', 'profissionais') : '' };
      });
      var cidades = [];
      profs.forEach(function (p) {
        var c = cidades.filter(function (x) { return x.slug === p.cidade_slug; })[0];
        if (!c) { c = { slug: p.cidade_slug, nome: p.cidade, estado: p.estado, total: 0, bairros: [] }; cidades.push(c); }
        c.total++;
        if (c.bairros.indexOf(p.bairro) === -1) c.bairros.push(p.bairro);
      });
      return { profissionais: profs, especialidades: especialidades, cidades: cidades };
    });
  };

  /* ---------- WhatsApp ---------- */
  /* Devolve '' quando não há contato válido: quem chama não desenha o botão. */
  MK.whatsappURL = function (numero, mensagem) {
    var n = String(numero || '').replace(/\D/g, '');
    if (MK.demo || !MK.config.contatoLiberado || !n) return '';
    return 'https://wa.me/' + n + '?text=' + encodeURIComponent(mensagem || '');
  };

  MK.mensagemProfissional = function (p) {
    return 'Olá, ' + (p.nome || '') + '! Encontrei seu perfil na Medicaralia e gostaria de agendar um atendimento de '
      + (p.especialidade || 'saúde') + '. Pode me passar os horários disponíveis?';
  };

  /* ---------- Horários ----------
     p.agenda = { seg: ['09:00'], ... }. Horário é preferência: quem confirma é o profissional. */
  var DIAS = [['seg', 'Segunda'], ['ter', 'Terça'], ['qua', 'Quarta'], ['qui', 'Quinta'],
              ['sex', 'Sexta'], ['sab', 'Sábado'], ['dom', 'Domingo']];
  MK.agendaHTML = function (p) {
    var linhas = DIAS.filter(function (d) { return ((p.agenda || {})[d[0]] || []).length; }).map(function (d) {
      return '<div class="mk-agenda-dia"><strong>' + d[1] + '</strong><div>' + p.agenda[d[0]].map(function (h) {
        return '<button type="button" class="mk-slot" aria-pressed="false" data-mk-slot="' +
          MK.esc(d[1] + ' às ' + h) + '">' + MK.esc(h) + '</button>';
      }).join('') + '</div></div>';
    }).join('');
    if (!linhas) return '';
    return '<div class="mk-card"><h2>Horários de atendimento</h2>' + linhas +
      '<p id="mk-slot-aviso" role="status">O horário escolhido é uma preferência; o profissional confirma.</p></div>';
  };

  /* ---------- Filtragem ---------- */
  MK.filtrar = function (lista, f) {
    f = f || {};
    var termo = MK.slugify(f.q || '');
    return lista.filter(function (p) {
      if (f.especialidade && p.especialidade_slug !== f.especialidade) return false;
      if (f.cidade && p.cidade_slug !== f.cidade) return false;
      if (f.bairro && MK.slugify(p.bairro) !== MK.slugify(f.bairro)) return false;
      if (f.online && !p.atende_online) return false;
      if (f.convenio && !p.aceita_convenio) return false;
      if (termo) {
        var alvo = MK.slugify([
          p.nome, p.especialidade, p.cidade, p.bairro, p.descricao,
          (p.servicos || []).join(' ')
        ].join(' '));
        if (alvo.indexOf(termo) === -1) return false;
      }
      return true;
    });
  };

  MK.ordenar = function (lista, criterio) {
    var c = lista.slice();
    if (criterio === 'nome') {
      c.sort(function (a, b) { return String(a.nome).localeCompare(String(b.nome), 'pt-BR'); });
    } else if (criterio === 'preco') {
      c.sort(function (a, b) { return (a.preco_consulta || 1e9) - (b.preco_consulta || 1e9); });
    } else if (criterio === 'especialidade') {
      c.sort(function (a, b) { return String(a.especialidade).localeCompare(String(b.especialidade), 'pt-BR'); });
    }
    return c;
  };

  MK.formatarPreco = function (v) {
    if (!v && v !== 0) return 'Sob consulta';
    return 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 0 });
  };

  /* ---------- Leaflet sob demanda ---------- */
  var leafletPromise = null;
  MK.carregarLeaflet = function () {
    if (global.L && global.L.map) return Promise.resolve(global.L);
    if (leafletPromise) return leafletPromise;

    leafletPromise = new Promise(function (resolve, reject) {
      var encerrado = false;
      var finalizar = function (fn, arg) {
        if (encerrado) return;
        encerrado = true;
        clearTimeout(limite);
        fn(arg);
      };

      // Sem isto, uma CDN lenta deixa o mapa preso em "Carregando mapa…" para sempre.
      var limite = setTimeout(function () {
        leafletPromise = null; // permite nova tentativa depois
        finalizar(reject, new Error('O mapa demorou demais para carregar.'));
      }, MK.config.leafletTimeout);

      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = MK.config.leafletCSS;
      css.crossOrigin = '';
      document.head.appendChild(css);

      var s = document.createElement('script');
      s.src = MK.config.leafletJS;
      s.crossOrigin = '';
      s.onload = function () { finalizar(resolve, global.L); };
      s.onerror = function () {
        leafletPromise = null;
        finalizar(reject, new Error('Não foi possível carregar o mapa.'));
      };
      document.body.appendChild(s);
    });
    return leafletPromise;
  };

  MK.criarTiles = function (mapa) {
    return global.L.tileLayer(MK.config.tileURL, {
      maxZoom: 19,
      attribution: MK.config.tileAttr
    }).addTo(mapa);
  };

  MK.pinIcon = function (ativo) {
    return global.L.divIcon({
      className: 'mk-map-pin-wrap' + (ativo ? ' is-active' : ''),
      html: '<span class="mk-map-pin" aria-hidden="true"></span>',
      iconSize: [20, 20],
      iconAnchor: [10, 20],
      popupAnchor: [0, -18]
    });
  };

  /* Cria um mapa com os profissionais recebidos.
     opcoes: { estatico: bool, padding: [x,y], aoClicar: fn(profissional) } */
  MK.montarMapa = function (node, profissionais, opcoes) {
    opcoes = opcoes || {};
    if (!node || !global.L) return null;

    var comCoord = (profissionais || []).filter(function (p) {
      return typeof p.lat === 'number' && typeof p.lng === 'number';
    });

    var mapa = global.L.map(node, opcoes.estatico ? {
      zoomControl: false, attributionControl: false, dragging: false,
      scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false,
      keyboard: false, touchZoom: false
    } : {
      zoomControl: true, attributionControl: true, scrollWheelZoom: false
    });

    MK.criarTiles(mapa);

    if (!comCoord.length) {
      mapa.setView([-15.78, -47.93], 4);
      return { mapa: mapa, marcadores: [] };
    }

    var bounds = [];
    var marcadores = comCoord.map(function (p) {
      var m = global.L.marker([p.lat, p.lng], { icon: MK.pinIcon(false) }).addTo(mapa);
      m.bindPopup(
        '<div class="mk-map-pop">' +
        '<div class="mk-map-pop-name">' + MK.esc(p.nome) + '</div>' +
        '<div class="mk-map-pop-esp">' + MK.esc(p.especialidade) + '</div>' +
        '<div style="font-size:.78rem;color:#5c7a8a;margin-bottom:6px">' +
        MK.esc(p.bairro) + ' · ' + MK.esc(p.cidade) + '/' + MK.esc(p.estado) + '</div>' +
        '<a href="' + MK.url('profissional/?p=' + encodeURIComponent(p.slug)) + '">Ver perfil completo →</a>' +
        '</div>'
      );
      if (opcoes.aoClicar) {
        m.on('click', function () { opcoes.aoClicar(p); });
      }
      bounds.push([p.lat, p.lng]);
      return { marker: m, prof: p };
    });

    if (bounds.length === 1) {
      mapa.setView(bounds[0], 14);
    } else {
      mapa.fitBounds(bounds, { padding: opcoes.padding || [30, 30], maxZoom: 13 });
    }

    return { mapa: mapa, marcadores: marcadores };
  };

  /* ---------- Ano no rodapé ---------- */
  MK.anoAtual = function () {
    document.querySelectorAll('[data-mk-ano]').forEach(function (el) {
      el.textContent = new Date().getFullYear();
    });
  };

  document.addEventListener('DOMContentLoaded', MK.anoAtual);

  if (MK.demo) {
    var robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    document.head.appendChild(robots);
    document.addEventListener('DOMContentLoaded', function () {
      var barra = document.querySelector('.mk-demo-bar .mk-wrap');
      if (barra) barra.innerHTML = '<strong>Demonstração.</strong> Todos os profissionais abaixo são fictícios. ' +
        'Não há contato nem agendamento. <a href="' + MK.raiz + '"><u>Sair da demonstração</u></a>';
    });
    /* Os links relativos do HTML continuam na demonstração. */
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || a.closest('.mk-demo-bar') || a.origin !== global.location.origin) return;
      a.href = manterDemo(a.href);
    }, true);
  }

  MK.initials = function(nome) { return String(nome || '').trim().split(/\s+/).filter(Boolean).slice(0,2).map(function(w) { return w.charAt(0).toUpperCase(); }).join('') || 'P'; };
  global.MK = MK;
})(window);
