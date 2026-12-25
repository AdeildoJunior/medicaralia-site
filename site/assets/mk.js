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
    leafletCSS: MK.raiz + 'assets/vendor/leaflet/leaflet.css',
    leafletJS: MK.raiz + 'assets/vendor/leaflet/leaflet.js',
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
      document.head.appendChild(css);

      var s = document.createElement('script');
      s.src = MK.config.leafletJS;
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

  /* Pinos, popups e tela ampliada ficam em mapa.js. */

  /* ---------- Ano no rodapé ---------- */
  MK.anoAtual = function () {
    document.querySelectorAll('[data-mk-ano]').forEach(function (el) {
      el.textContent = new Date().getFullYear();
    });
  };

  document.addEventListener('DOMContentLoaded', MK.anoAtual);

  /* ---------- Menu no celular, atalho de teclado e ajuda ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    var topo = document.querySelector('.mk-header'), nav = topo && topo.querySelector('.mk-nav');
    if (nav) {
      nav.id = nav.id || 'mk-nav';
      var cad = topo.querySelector('.mk-header-inner > .mk-btn');
      if (cad) {
        var item = document.createElement('a');
        item.className = 'mk-nav-link mk-nav-cad'; item.href = cad.getAttribute('href'); item.textContent = cad.textContent.trim();
        nav.append(item);
      }
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'mk-menu'; b.textContent = 'Menu';
      b.setAttribute('aria-controls', nav.id); b.setAttribute('aria-expanded', 'false');
      topo.querySelector('.mk-header-inner').append(b);
      topo.classList.add('com-menu');
      var abrir = function (sim) {
        topo.classList.toggle('menu-aberto', sim);
        b.setAttribute('aria-expanded', String(sim)); b.textContent = sim ? 'Fechar' : 'Menu';
      };
      b.onclick = function () { abrir(!topo.classList.contains('menu-aberto')); };
      nav.addEventListener('click', function () { abrir(false); });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && topo.classList.contains('menu-aberto')) { abrir(false); b.focus(); }
      });
      nav.querySelectorAll('a').forEach(function (a) { if (a.pathname === location.pathname) a.setAttribute('aria-current', 'page'); });
    }
    var principal = document.querySelector('main');
    if (principal) {
      principal.id = principal.id || 'conteudo'; principal.tabIndex = -1;
      var pular = document.createElement('a');
      pular.className = 'mk-pular'; pular.href = '#' + principal.id; pular.textContent = 'Pular para o conteúdo';
      document.body.prepend(pular);
    }
    var zap = MK.whatsappURL(MK.config.whatsappPlataforma, 'Olá! Gostaria de informações sobre a Medicaralia.');
    if (zap) {
      var ajuda = document.createElement('a');
      ajuda.className = 'mk-btn mk-btn-primary mk-ajuda'; ajuda.href = zap; ajuda.target = '_blank'; ajuda.rel = 'noopener';
      ajuda.textContent = 'Falar no WhatsApp'; document.body.append(ajuda);
    }
  });

  if (MK.demo) {
    var robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex';
    document.head.appendChild(robots);
    document.addEventListener('DOMContentLoaded', function () {
      var barra = document.querySelector('.mk-demo-bar .mk-wrap');
      if (barra) barra.innerHTML = '<strong>Demonstração.</strong> Todos os profissionais abaixo são fictícios. ' +
        'Sem contato ou reserva real. <a href="' + MK.raiz + '"><u>Sair da demonstração</u></a>';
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
