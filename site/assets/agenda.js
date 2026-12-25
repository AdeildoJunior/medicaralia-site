/* Agendamento da página inicial: especialidade, cidade, profissional, data e horário,
   sincronizados com o mapa. Em pré-lançamento usa apenas perfis fictícios. */
(function (M) {
  'use strict';
  var esc = M.esc;
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  function doisDig(n) { return String(n).padStart(2, '0'); }
  function porExtenso(iso) {
    return new Date(iso + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  M.agendaInicial = function (base) {
    var raiz = document.getElementById('agendar');
    if (!raiz) return;
    var ficticio = M.demo || !base.profissionais.length;
    var fonte = base.profissionais.length ? Promise.resolve(base.profissionais)
      : M.loadJSON('demo/profissionais.json').then(function (d) { return (d && d.profissionais) || []; });
    fonte.then(function (todos) {
      if (!todos.length) { raiz.hidden = true; return; }
      montar(raiz, todos, ficticio, base.especialidades);
    });
  };

  function montar(raiz, todos, ficticio, especialidades) {
    var $ = function (s) { return raiz.querySelector(s); };
    var esp = $('#ag-esp'), cidade = $('#ag-cidade'), prof = $('#ag-prof'), cal = $('#ag-cal'),
      horas = $('#ag-horas'), resumo = $('#ag-resumo'), mapaNode = $('#ag-mapa');
    var st = { dia: '', hora: '', mes: null }, inst = null, lista = [];
    $('#ag-aviso').hidden = !ficticio;

    function perfil(p, extra) {
      return M.raiz + 'profissional/?' + (ficticio ? 'demo=1&' : '') + 'p=' + encodeURIComponent(p.slug) + (extra || '');
    }
    function atual() { return lista.filter(function (p) { return p.slug === prof.value; })[0]; }
    function livres(p) { return M.slots(p).filter(function (t) { return !M.ocupado(p, t); }); }
    function opcoes(sel, itens, valor) {
      sel.innerHTML = itens.map(function (i) { return '<option value="' + esc(i[0]) + '">' + esc(i[1]) + '</option>'; }).join('');
      if (itens.some(function (i) { return i[0] === valor; })) sel.value = valor;
    }

    var cidades = [], vistos = {};
    todos.forEach(function (p) {
      if (!vistos[p.cidade_slug]) { vistos[p.cidade_slug] = 1; cidades.push([p.cidade_slug, p.cidade + '/' + p.estado]); }
    });
    opcoes(cidade, cidades, 'rio-de-janeiro-rj');

    function filtrar(manter) {
      var naCidade = todos.filter(function (p) { return p.cidade_slug === cidade.value; });
      var slugs = naCidade.map(function (p) { return p.especialidade_slug; });
      opcoes(esp, [['', 'Todas as especialidades']].concat(especialidades.filter(function (e) {
        return slugs.indexOf(e.slug) !== -1;
      }).map(function (e) { return [e.slug, e.nome]; })), esp.value);
      lista = naCidade.filter(function (p) { return !esp.value || p.especialidade_slug === esp.value; });
      opcoes(prof, lista.map(function (p) { return [p.slug, p.nome + ' · ' + p.especialidade]; }), manter);
      escolherProf(false);
      desenharMapa();
    }

    function escolherProf(centralizar) {
      var p = atual(), t = p ? livres(p) : [];
      st.dia = t.length ? t[0].slice(0, 10) : '';
      st.hora = '';
      st.mes = (st.dia || new Date().toISOString().slice(0, 10)).slice(0, 7);
      calendario(); horarios(); resumir();
      if (inst && p) inst.selecionar(p.slug, centralizar);
    }

    function calendario(foco) {
      var p = atual(), dias = {}, meses = {};
      (p ? livres(p) : []).forEach(function (t) { dias[t.slice(0, 10)] = 1; meses[t.slice(0, 7)] = 1; });
      var ms = Object.keys(meses).sort(), a = +st.mes.slice(0, 4), m = +st.mes.slice(5) - 1;
      var inicio = new Date(a, m, 1).getDay(), total = new Date(a, m + 1, 0).getDate(), html = '';
      for (var v = 0; v < inicio; v++) html += '<span></span>';
      for (var d = 1; d <= total; d++) {
        var iso = st.mes + '-' + doisDig(d);
        html += '<button type="button" data-dia="' + iso + '"' + (dias[iso] ? '' : ' disabled') + ' aria-pressed="' + (iso === st.dia) +
          '" aria-label="' + esc(porExtenso(iso)) + (dias[iso] ? '' : ', sem horários') + '">' + d + '</button>';
      }
      cal.innerHTML = '<div class="ag-mes"><button type="button" data-mes="-1" aria-label="Mês anterior"' + (ms.length && ms[0] < st.mes ? '' : ' disabled') + '>‹</button>' +
        '<strong aria-live="polite">' + MESES[m] + ' de ' + a + '</strong>' +
        '<button type="button" data-mes="1" aria-label="Próximo mês"' + (ms.length && ms[ms.length - 1] > st.mes ? '' : ' disabled') + '>›</button></div>' +
        '<div class="ag-semana" aria-hidden="true"><span>D</span><span>S</span><span>T</span><span>Q</span><span>Q</span><span>S</span><span>S</span></div>' +
        '<div class="ag-dias">' + html + '</div>';
      if (foco) { var b = cal.querySelector(foco); if (b) b.focus(); }
    }

    function horarios() {
      var p = atual();
      var t = p ? M.slots(p).filter(function (x) { return x.slice(0, 10) === st.dia; }) : [];
      horas.innerHTML = t.length ? t.map(function (x) {
        var h = x.slice(11), oc = M.ocupado(p, x);
        return '<button type="button" data-hora="' + h + '" aria-pressed="' + (h === st.hora) + '"' + (oc ? ' disabled' : '') + '><b>' + h + '</b><small>' + (oc ? 'Ocupado' : 'Livre') + '</small></button>';
      }).join('') : '<p>Sem horários nos próximos 14 dias.</p>';
    }

    function resumir() {
      var p = atual();
      if (!p) { resumo.innerHTML = ''; return; }
      resumo.innerHTML = '<p>' + (st.hora
        ? '<strong>' + esc(p.nome) + '</strong><br>' + esc(porExtenso(st.dia)) + ', às ' + st.hora + ' · ' + esc(M.formatarPreco(p.preco_consulta))
        : 'Escolha um horário para continuar.') + '</p>' +
        (st.hora ? '<a class="mk-btn mk-btn-primary" href="' + esc(perfil(p, ficticio ? '#horario=' + st.dia + 'T' + st.hora : '')) + '">' + (ficticio ? 'Simular agendamento' : 'Continuar no perfil') + '</a>'
          : '<a class="mk-btn mk-btn-ghost" href="' + esc(perfil(p)) + '">Ver perfil</a>');
    }

    function desenharMapa() {
      if (!window.L || !mapaNode.dataset.pronto) return;
      if (inst) { inst.mapa.remove(); inst = null; }
      mapaNode.textContent = '';
      inst = M.montarMapa(mapaNode, lista, {
        mini: true, ficticio: ficticio, perfil: perfil,
        aoClicar: function (p) { prof.value = p.slug; escolherProf(false); }
      });
      var p = atual();
      if (p) inst.selecionar(p.slug, false);
    }

    cidade.onchange = function () { esp.value = ''; filtrar(); };
    esp.onchange = function () { filtrar(prof.value); };
    prof.onchange = function () { escolherProf(true); };
    cal.onclick = function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.mes) {
        var d = new Date(+st.mes.slice(0, 4), +st.mes.slice(5) - 1 + +b.dataset.mes, 1);
        st.mes = d.getFullYear() + '-' + doisDig(d.getMonth() + 1);
        return calendario('[data-dia]:not([disabled])');
      }
      st.dia = b.dataset.dia; st.hora = '';
      calendario('[data-dia="' + st.dia + '"]'); horarios(); resumir();
    };
    horas.onclick = function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      st.hora = b.dataset.hora;
      horas.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      resumir();
    };
    $('#ag-ampliar').onclick = function () {
      M.mapaAmplo(lista, {
        ficticio: ficticio, perfil: perfil, ativo: null,
        escolher: function (p) {
          prof.value = p.slug; escolherProf(true);
          cal.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      });
    };

    filtrar();
    M.aoAparecer(mapaNode, function () {
      M.carregarLeaflet().then(function () { mapaNode.dataset.pronto = '1'; desenharMapa(); })
        .catch(function () { mapaNode.textContent = 'O mapa não carregou agora. O agendamento continua funcionando.'; });
    });
  }
})(window.MK);
