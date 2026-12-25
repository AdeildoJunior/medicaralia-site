/* Demonstração: tudo fictício, tudo no navegador. Usa o mesmo motor do servidor. */
import { criar, executar, aplicarEfeitos, vistaPara, vistaVerificacao, ErroRegra } from './operacoes.js';
import { FLAGS, REGRAS_PADRAO, filtrarTexto } from './regras.js';
import { FINAIS } from './estados.js';
import { GENESE, elo, sha256 } from './prova.js';
import { gerarPdf } from './documento.js';
import * as C from './cadastro.js';

const CHAVE = 'mk_plantoes_demo_1', DIA = 86400000;
export const PESSOAS = {
  helena: { nome: 'Dra. Helena Prado', papel: 'medico', texto: 'Médica' }, rafael: { nome: 'Dr. Rafael Nunes', papel: 'medico', texto: 'Médico' },
  coordenacao: { nome: 'Coordenação', papel: 'coordenacao', texto: 'Hospital e UPA' }, equipe: { nome: 'Equipe Medicaralia', papel: 'admin', texto: 'Conferência' },
};
const nega = (c, m) => { throw new ErroRegra(c, m); };
let memoria = null;
const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE)); } catch { return null; } };
const guardar = (e) => { memoria = e; try { localStorage.setItem(CHAVE, JSON.stringify(e)); } catch { /* segue só na memória */ } };
const VAZIO = () => ({ n: 0, em: Date.now(), medicos: [], instituicoes: [], vinculos: [], escala: [], operacoes: [], trilhas: {}, mensagens: [], avisos: [], disponibilidades: [], pedidos: [] });

export class Demo {
  constructor(pessoa = 'helena') { this.pessoa = PESSOAS[pessoa] ? pessoa : 'helena'; this.relogio = () => new Date(); }
  async abrir() {
    const s = memoria || ler();
    if (s?.operacoes && Date.now() - s.em < 2 * DIA) { memoria = s; this.e = s; } else { this.e = VAZIO(); await semear(this); guardar(this.e); }
    await this.expirar(); return this;
  }
  recarregar() { const s = ler(); if (s) { memoria = s; this.e = s; } }
  async zerar() { this.e = VAZIO(); await semear(this); guardar(this.e); }
  novoId = () => 'd' + ++this.e.n;
  ator(p = this.pessoa) { const x = PESSOAS[p]; return { tipo: x?.papel || 'medico', id: p, instituicoes: x?.papel === 'coordenacao' ? ['serra', 'norte'] : [], mfa: true }; }
  ctx(ator, inst) {
    const e = this.e;
    return { ator, agora: this.relogio(), flags: FLAGS, instituicao: e.instituicoes.find((i) => i.id === inst), novoId: this.novoId, demonstracao: true, medico: (i) => e.medicos.find((m) => m.id === i),
      vinculo: (i) => e.vinculos.find((v) => v.medico_id === i && v.instituicao_id === inst) || null, agenda: (i) => e.escala.filter((x) => x.medico_id === i), ativas: e.operacoes.filter((o) => !FINAIS.includes(o.estado)) };
  }
  /* Trabalha numa cópia: se algo falha no meio, nada fica gravado. */
  async tx(f) {
    if (!this.semeando) this.recarregar();
    const antes = JSON.stringify(this.e);
    try { const r = await f(); if (!this.semeando) guardar(this.e); return r; } catch (x) { this.e = JSON.parse(antes); memoria = this.e; throw x; }
  }
  async gravar(r) {
    const e = this.e, op = r.op;
    if (r.efeitos.length) e.escala = aplicarEfeitos(e.escala, r.efeitos, this.novoId);
    const i = e.operacoes.findIndex((o) => o.id === op.id); if (i < 0) e.operacoes.push(op); else e.operacoes[i] = op;
    const t = (e.trilhas[op.id] ||= []);
    for (const ev of r.eventos) { const ant = t.at(-1)?.hash || GENESE, corpo = { seq: t.length + 1, ...ev }; t.push({ ...corpo, anterior: ant, hash: await elo(ant, corpo) }); }
    r.avisos.forEach((a) => e.avisos.push({ id: this.novoId(), ...a, lido_em: null }));
    return op;
  }
  criar(d, p) { return this.tx(async () => { const a = this.ator(p); return vistaPara(await this.gravar(await criar(d, this.ctx(a, d.instituicao_id))), a); }); }
  executar(id, acao, d, p) {
    return this.tx(async () => {
      const a = typeof p === 'object' ? p : this.ator(p), op = this.e.operacoes.find((o) => o.id === id);
      if (!op || !vistaPara(op, a)) nega('nao_encontrada', 'Operação não encontrada.');
      const c = this.ctx(a, op.instituicao_id); let o = await this.gravar(await executar(op, acao, d, c));
      if (acao === 'autorizar') o = await this.gravar(await executar(o, 'registrar_pdf', { pdf_sha256: await sha256(await this.pdfDe(o)) }, c));
      return vistaPara(o, a);
    });
  }
  async expirar() { for (const o of [...this.e.operacoes]) if (['publicado', 'em_negociacao', 'em_analise', 'autorizado', 'assinando'].includes(o.estado) && o.plantao.inicio && new Date(o.plantao.inicio) <= this.relogio()) await this.executar(o.id, 'expirar', {}, { tipo: 'sistema', id: 'relogio', instituicoes: [], mfa: true }); }
  pdfDe(op) {
    const p = (i) => { const m = this.e.medicos.find((x) => x.id === i); return m ? { nome: m.nome, crm: m.crm, uf: m.uf_crm } : null; };
    return gerarPdf(op, this.e.instituicoes.find((i) => i.id === op.instituicao_id), { titular: p(op.titular_id), substituto: p(op.substituto_id), coordenacao: { nome: 'Coordenação fictícia' } }, { base: new URL('../../verificar/?demo=1', import.meta.url).href, demonstracao: true });
  }
  async pdf(id) { const a = this.ator(), o = this.e.operacoes.find((x) => x.id === id), v = o && vistaPara(o, a); if (!v?.documento) nega('nao_encontrada', 'Documento não encontrado.'); return this.pdfDe(o); }
  async verificar(codigo) { const o = this.e.operacoes.find((x) => x.codigo === codigo); return o ? vistaVerificacao(o, this.e.instituicoes.find((i) => i.id === o.instituicao_id), (i) => this.e.medicos.find((m) => m.id === i)?.nome) : null; }
  exemplo() { return this.e.operacoes.find((o) => o.estado === 'concluido')?.codigo; }

  /* O mesmo recorte que o banco faz no servidor. */
  estado() {
    const e = this.e, a = this.ator(), ops = e.operacoes.map((o) => vistaPara(o, a)).filter(Boolean), minhas = ops.filter((o) => !o.resumida), I = a.instituicoes, adm = a.tipo === 'admin', med = a.tipo === 'medico';
    const vistos = new Set(minhas.flatMap((o) => [o.titular_id, o.substituto_id, ...o.interessados.map((i) => i.medico_id)])); vistos.add(a.id);
    if (!med) e.vinculos.forEach((v) => (adm || I.includes(v.instituicao_id)) && vistos.add(v.medico_id));
    const para = (x) => x.para === a.id || (I.length && I.some((i) => x.para === 'inst:' + i)) || (adm && x.para === 'admin');
    return structuredClone({
      eu: { id: a.id, tipo: a.tipo, instituicoes: I, medico: e.medicos.find((m) => m.id === a.id) || null }, instituicoes: e.instituicoes, operacoes: minhas, oportunidades: ops.filter((o) => ['publicado', 'em_negociacao'].includes(o.estado)),
      medicos: e.medicos.filter((m) => adm || vistos.has(m.id)), vinculos: e.vinculos.filter((v) => adm || v.medico_id === a.id || I.includes(v.instituicao_id)), escala: e.escala.filter((x) => adm || x.medico_id === a.id || I.includes(x.instituicao_id)),
      avisos: e.avisos.filter(para).reverse(), disponibilidades: e.disponibilidades.filter((x) => x.medico_id === a.id || (I.length && e.vinculos.some((v) => v.medico_id === x.medico_id && I.includes(v.instituicao_id)))), denuncias: adm ? e.mensagens.filter((m) => m.denunciada) : [],
    });
  }
  trilha(id) { const o = this.e.operacoes.find((x) => x.id === id), v = o && vistaPara(o, this.ator()); return v && !v.resumida ? this.e.trilhas[id] || [] : []; }
  ladoA(o) { const a = this.ator(); return o.titular_id ? o.titular_id === a.id : a.instituicoes.includes(o.instituicao_id); }
  mensagens(id, medico) { const o = this.e.operacoes.find((x) => x.id === id); if (!o || !(this.pessoa === medico || this.ladoA(o))) return []; return this.e.mensagens.filter((m) => m.operacao_id === id && m.medico_id === medico); }

  comando(tipo, d) {
    return this.tx(async () => {
      const e = this.e, a = this.ator(), agora = this.relogio().toISOString(), so = (t) => a.tipo === t || nega('permissao', 'Sem permissão.'), minha = (i) => (so('coordenacao') && I(i)) || nega('permissao', 'Sem permissão.'), I = (i) => a.instituicoes.includes(i);
      const med = (i) => e.medicos.find((m) => m.id === i) || nega('nao_encontrada', 'Médico não encontrado.');
      switch (tipo) {
        case 'mensagem.escrever': { const o = e.operacoes.find((x) => x.id === d.operacao_id), f = filtrarTexto(d.texto); if (f) nega('texto', f); if (!o || !o.interessados.some((i) => i.medico_id === d.medico_id && i.ativo) || !(this.pessoa === d.medico_id || this.ladoA(o))) nega('permissao', 'Você não participa desta conversa.');
          e.mensagens.push({ id: this.novoId(), operacao_id: o.id, medico_id: d.medico_id, autor_id: a.id, texto: d.texto.trim(), em: agora, editada_em: null, denunciada: false }); break; }
        case 'mensagem.editar': { const m = e.mensagens.find((x) => x.id === d.id && x.autor_id === a.id), f = filtrarTexto(d.texto); if (!m) nega('permissao', 'Só o autor edita a mensagem.'); if (f) nega('texto', f); (m.historico ||= []).push(m.texto); m.texto = d.texto.trim(); m.editada_em = agora; break; }
        case 'mensagem.denunciar': { const m = e.mensagens.find((x) => x.id === d.id), o = m && e.operacoes.find((x) => x.id === m.operacao_id); if (!o || !(this.pessoa === m.medico_id || this.ladoA(o))) nega('permissao', 'Sem permissão.'); m.denunciada = true; e.avisos.push({ id: this.novoId(), para: 'admin', operacao_id: o.id, texto: 'Uma mensagem foi denunciada.', em: agora, lido_em: null }); break; }
        case 'avisos.ler': this.estado().avisos.forEach((x) => { const y = e.avisos.find((z) => z.id === x.id); y.lido_em ||= agora; }); break;
        case 'vinculo.pedir': { so('medico'); C.validarRegime(d.regime); if (e.vinculos.some((v) => v.medico_id === a.id && v.instituicao_id === d.instituicao_id)) nega('duplicado', 'Este vínculo já existe.'); e.vinculos.push({ medico_id: a.id, instituicao_id: d.instituicao_id, regime: d.regime, habilitado: false }); break; }
        case 'disponibilidade.salvar': so('medico'); e.disponibilidades.push({ id: this.novoId(), medico_id: a.id, ...C.validarPeriodo(d) }); break;
        case 'disponibilidade.remover': e.disponibilidades = e.disponibilidades.filter((x) => x.id !== d.id || x.medico_id !== a.id); break;
        case 'vinculo.habilitar': { minha(d.instituicao_id); const v = e.vinculos.find((x) => x.medico_id === d.medico_id && x.instituicao_id === d.instituicao_id); if (d.habilitado && med(d.medico_id).crm_situacao !== 'ativo') nega('crm', 'O CRM ainda não foi conferido.'); v.habilitado = !!d.habilitado; break; }
        case 'regras.salvar': minha(d.instituicao_id); e.instituicoes.find((i) => i.id === d.instituicao_id).regras = C.validarRegras(d.regras); break;
        case 'escala.importar': { minha(d.instituicao_id); const h = e.vinculos.filter((v) => v.instituicao_id === d.instituicao_id && v.habilitado).map((v) => med(v.medico_id)), r = C.lerPlanilha(d.csv, h, e.escala); if (r.problemas.length || d.conferir) return r; r.boas.forEach((x) => e.escala.push({ id: this.novoId(), instituicao_id: d.instituicao_id, ...x })); return r; }
        case 'medico.conferir': { so('admin'); if (!C.VERIFICACOES[d.chave]) nega('cadastro', 'Item desconhecido.'); const m = med(d.medico_id); if (String(d.evidencia || '').trim().length < 5) nega('cadastro', 'Descreva o que foi conferido.'); m.verificacoes[d.chave] = { em: agora, validade: new Date(Date.now() + 180 * DIA).toISOString(), evidencia: d.evidencia }; if (d.chave === 'crm') m.crm_situacao = 'ativo'; break; }
        case 'medico.suspender': { so('admin'); med(d.medico_id).crm_situacao = d.suspenso ? 'suspenso' : 'ativo'; break; }
        case 'instituicao.conferir': { so('admin'); if (String(d.evidencia || '').trim().length < 5) nega('cadastro', 'Descreva o que foi conferido.'); e.instituicoes.find((i) => i.id === d.instituicao_id).participante = !!d.participante; break; }
        default: nega('acao', 'Ação desconhecida.');
      }
      return null;
    });
  }
}

async function semear(D) {
  D.semeando = true;
  const e = D.e, hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10), t0 = +new Date(hoje + 'T00:00:00-03:00'), quando = (d, h) => new Date(t0 + d * DIA + h * 3600000).toISOString(), ate = quando(150, 0), em = quando(-20, 9);
  const med = (id, nome, crm, esp, ok = true) => e.medicos.push({ id, nome, crm, uf_crm: 'RJ', crm_situacao: ok ? 'ativo' : 'nao_conferido', especialidades: esp, verificacoes: ok ? Object.fromEntries(Object.keys(C.VERIFICACOES).map((k) => [k, { em, validade: ate }])) : {} });
  med('helena', 'Dra. Helena Prado', '0000101', ['Clínica médica']); med('rafael', 'Dr. Rafael Nunes', '0000102', ['Clínica médica', 'Emergência']); med('lia', 'Dra. Lia Campos', '0000103', ['Pediatria', 'Clínica médica']); med('otavio', 'Dr. Otávio Reis', '0000104', ['Clínica médica']); med('marina', 'Dra. Marina Teles', '0000105', ['Clínica médica'], false);
  const todas = [...REGRAS_PADRAO.modalidades, 'parcial'];
  e.instituicoes.push({ id: 'serra', nome: 'Hospital Modelo da Serra', tipo: 'Hospital privado', natureza: 'privada', uf: 'RJ', cidade: 'Rio de Janeiro', participante: true, regras: { ...REGRAS_PADRAO, modalidades: todas, base_normativa: 'Norma interna de escalas (exemplo)' } },
    { id: 'norte', nome: 'UPA Exemplo Norte', tipo: 'UPA', natureza: 'publica', uf: 'RJ', cidade: 'Niterói', participante: true, regras: { ...REGRAS_PADRAO, modalidades: todas, base_normativa: 'Portaria de escalas (exemplo)', antecedencia_horas: 24 } },
    { id: 'horizonte', nome: 'Clínica Horizonte Fictícia', tipo: 'Clínica', natureza: 'privada', uf: 'RJ', cidade: 'Rio de Janeiro', participante: false, regras: {} });
  const vin = (m, i, regime, habilitado = true) => e.vinculos.push({ medico_id: m, instituicao_id: i, regime, habilitado });
  vin('helena', 'serra', 'clt_privado'); vin('rafael', 'serra', 'clt_privado'); vin('lia', 'serra', 'pj'); vin('otavio', 'norte', 'estatutario'); vin('helena', 'norte', 'estatutario'); vin('marina', 'serra', 'autonomo', false);
  const esc = (id, m, i, d, h = 7, dur = 12, setor = 'Pronto-socorro', esp = 'Clínica médica') => e.escala.push({ id, medico_id: m, instituicao_id: i, inicio: quando(d, h), fim: quando(d, h + dur), setor, especialidade: esp, tipo: 'presencial' });
  esc('eh0', 'helena', 'serra', -2); esc('eh1', 'helena', 'serra', 3, 19); esc('eh2', 'helena', 'serra', 6); esc('eh3', 'helena', 'serra', 10); esc('eh4', 'helena', 'norte', 17); esc('eh5', 'helena', 'serra', 20, 7, 12, 'Enfermaria');
  esc('er1', 'rafael', 'serra', 5); esc('er2', 'rafael', 'serra', 8); esc('er3', 'rafael', 'serra', 14, 19); esc('el1', 'lia', 'serra', 7, 7, 12, 'Emergência pediátrica', 'Pediatria'); esc('el2', 'lia', 'serra', 12, 7, 12, 'Pronto-socorro'); esc('eo1', 'otavio', 'norte', 4); esc('eo2', 'otavio', 'norte', 9);
  const em_ = (d, h) => { D.relogio = () => new Date(quando(d, h)); };
  const acordo = async (d, p, titular, sub) => { const o = await D.criar(d, titular); await D.executar(o.id, 'interesse', {}, sub); const x = await D.executar(o.id, 'propor', p, sub); return D.executar(o.id, 'aceitar', { proposta_id: x.propostas.at(-1).id }, titular); };
  const assina = async (o, quem) => { for (const q of quem) await D.executar(o.id, 'assinar', { metodo: 'demonstracao' }, q); };
  em_(-6, 10); let o = await acordo({ modalidade: 'repasse_institucional', instituicao_id: 'serra', escala_id: 'eh0', valor_centavos: 130000 }, {}, 'helena', 'rafael'); await D.executar(o.id, 'autorizar', {}, 'coordenacao'); await assina(o, ['helena', 'rafael', 'coordenacao']); em_(-2, 7); await D.executar(o.id, 'iniciar', {}, 'rafael'); em_(-2, 19); await D.executar(o.id, 'encerrar', {}, 'rafael'); await D.executar(o.id, 'informar_pagamento', {}, 'coordenacao');
  const vaga = (modalidade, inst, plantao, valor, extra) => D.criar({ modalidade, instituicao_id: inst, plantao: { especialidade: 'Clínica médica', setor: 'Pronto-socorro', ...plantao }, valor_centavos: valor, valor_publico: true, ...extra }, 'coordenacao'), per = (d, h = 7, n = 12) => ({ inicio: quando(d, h), fim: quando(d, h + n) });
  em_(-1, 9); await vaga('extra', 'serra', per(13), 140000); await vaga('fixo', 'norte', { ...per(16, 19), repete: 'semanal', vezes: 8 }, 125000); await vaga('sobreaviso', 'serra', { ...per(11), especialidade: 'Pediatria', setor: 'Emergência pediátrica' }, 60000); await vaga('recrutamento', 'norte', { setor: 'Sala vermelha' }, null, { observacao: 'Banco de plantonistas para cobrir férias.' });
  await D.criar({ modalidade: 'permuta', instituicao_id: 'serra', escala_id: 'el2', observacao: 'Prefiro trocar por um dia de semana.' }, 'lia');
  await D.criar({ modalidade: 'repasse_institucional', instituicao_id: 'norte', escala_id: 'eo2' }, 'otavio');
  o = await D.criar({ modalidade: 'repasse_institucional', instituicao_id: 'serra', escala_id: 'eh2', valor_centavos: 130000 }, 'helena'); await D.executar(o.id, 'interesse', {}, 'rafael'); await D.executar(o.id, 'propor', { observacao: 'Consigo chegar às 6h45.' }, 'rafael');
  e.mensagens.push({ id: D.novoId(), operacao_id: o.id, medico_id: 'rafael', autor_id: 'rafael', texto: 'Oi, Helena. Posso assumir o plantão inteiro.', em: quando(-1, 9.2), editada_em: null, denunciada: false }, { id: D.novoId(), operacao_id: o.id, medico_id: 'rafael', autor_id: 'helena', texto: 'Ótimo. Você já conhece o setor?', em: quando(-1, 9.4), editada_em: null, denunciada: false });
  o = await acordo({ modalidade: 'permuta', instituicao_id: 'serra', escala_id: 'er2' }, { contrapartida_id: 'eh3' }, 'rafael', 'helena');
  o = await acordo({ modalidade: 'repasse_institucional', instituicao_id: 'serra', escala_id: 'eh1', valor_centavos: 145000 }, {}, 'helena', 'rafael'); await D.executar(o.id, 'autorizar', {}, 'coordenacao'); await assina(o, ['rafael']);
  e.disponibilidades.push({ id: D.novoId(), medico_id: 'rafael', ...per(13) }, { id: D.novoId(), medico_id: 'lia', ...per(15, 19) });
  D.relogio = () => new Date(); const amanha = per(1, 19);
  await vaga('emergencial', 'serra', amanha, 160000);
  e.avisos.forEach((a) => { if (new Date(a.em) < quando(-1, 0)) a.lido_em = a.em; }); D.semeando = false;
}
