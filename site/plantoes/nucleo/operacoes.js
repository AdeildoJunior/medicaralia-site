/* Motor das operações de plantão. Puro: recebe a operação, o comando e o contexto, devolve a operação
   nova, os eventos da trilha, os efeitos na escala e os avisos. Quem chama grava tudo numa transação.

   ctx = { ator: { tipo: 'medico'|'coordenacao'|'admin'|'sistema', id, instituicoes: [], mfa },
           agora: Date, flags, instituicao, medico(id), vinculo(id), agenda(id), ativas: [operações vivas] } */
import { MODALIDADES, REGIMES, REGRAS_PADRAO, NIVEIS_ASSINATURA, avaliarModalidade, avaliarSubstituto, bloqueios, filtrarTexto, sobrepoe } from './regras.js';
import { transitar, FINAIS } from './estados.js';
import { canonico, sha256, novoProtocolo, codigo } from './prova.js';

export class ErroRegra extends Error {
  constructor(cod, msg, itens) { super(msg); this.codigo = cod; this.itens = itens || []; }
}
const falha = (c, m, i) => { throw new ErroRegra(c, m, i); };
const copia = (v) => JSON.parse(JSON.stringify(v));
const barrar = (lista) => { const b = bloqueios(lista); if (b.length) falha(b[0].codigo, b[0].texto, b); };
const iso = (d) => new Date(d).toISOString();

/* Todas as datas de um plantão, inclusive as repetições do plantão fixo. */
export function ocorrencias(p) {
  if (!p || !p.inicio) return [];
  const n = Math.min(Math.max(p.vezes || 1, 1), 52), out = [];
  for (let i = 0; i < n; i++) {
    const a = new Date(p.inicio), b = new Date(p.fim);
    if (p.repete === 'mensal') { const d = a.getUTCDate(); a.setUTCDate(1); a.setUTCMonth(a.getUTCMonth() + i); if (d > new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0)).getUTCDate()) continue; a.setUTCDate(d); b.setTime(+a + (new Date(p.fim) - new Date(p.inicio))); }
    else { const s = (p.repete === 'quinzenal' ? 14 : 7) * i; a.setUTCDate(a.getUTCDate() + s); b.setUTCDate(b.getUTCDate() + s); }
    out.push({ ...p, inicio: iso(a), fim: iso(b), repete: undefined, vezes: undefined });
  }
  return out;
}

function validarPlantao(p, agora) {
  if (!p?.inicio || !p?.fim || isNaN(new Date(p.inicio)) || isNaN(new Date(p.fim))) falha('data', 'Informe data e horário de início e fim.');
  const h = (new Date(p.fim) - new Date(p.inicio)) / 3600000;
  if (h <= 0) falha('data', 'O fim precisa ser depois do início.');
  if (h > 24) falha('data', 'Cada plantão pode ter no máximo 24 horas.');
  if (new Date(p.inicio) <= agora) falha('data', 'Este horário já passou.');
  if (!p.especialidade) falha('especialidade', 'Informe a especialidade.');
}
function validarValor(v) {
  if (v === null || v === undefined || v === '') return null;
  if (!Number.isInteger(v) || v <= 0 || v > 5000000) falha('valor', 'Informe um valor válido.');
  return v;
}

const papel = (op, ator) => {
  if (ator.tipo === 'medico') {
    if (ator.id === op.titular_id) return 'titular';
    if (ator.id === op.substituto_id) return 'substituto';
    if (op.interessados.some((i) => i.medico_id === ator.id && i.ativo)) return 'interessado';
  }
  if (ator.tipo === 'coordenacao' && ator.instituicoes?.includes(op.instituicao_id)) return 'coordenacao';
  if (ator.tipo === 'admin') return 'admin';
  if (ator.tipo === 'sistema') return 'sistema';
  return null;
};
export const papelEm = papel;

function exigirCoordenacao(op, ctx) {
  if (papel(op, ctx.ator) !== 'coordenacao') falha('permissao', 'Só a coordenação desta instituição pode fazer isso.');
  if (!ctx.instituicao?.participante) falha('instituicao', 'A instituição ainda não participa da Medicaralia.');
  if (!ctx.ator.mfa) falha('mfa', 'Confirme o segundo fator de acesso para decidir.');
}
/* Quem está do outro lado da mesa: o médico titular ou, nas vagas, a própria instituição. */
const ladoA = (op) => (MODALIDADES[op.modalidade].de === 'instituicao' ? 'coordenacao' : 'titular');

export function termosDe(op, instituicao) {
  return {
    versao: op.versao, protocolo: op.protocolo, modalidade: op.modalidade, instituicao: instituicao?.nome || op.instituicao_nome || '',
    cnes: instituicao?.cnes || null, titular_id: op.titular_id || null, substituto_id: op.substituto_id || null,
    plantao: op.plantao, contrapartida: op.contrapartida || null, valor_centavos: op.valor_centavos ?? null, pagador: op.pagador || null,
  };
}

/* Texto livre nunca carrega dado de paciente nem CPF. */
const texto = (t, obrig = true) => {
  if (!obrig && !String(t || '').trim()) return '';
  const e = filtrarTexto(t); if (e) falha('texto', e); return String(t).trim();
};

export async function criar(d, ctx) {
  const mod = MODALIDADES[d.modalidade], { ator, agora } = ctx;
  if (!mod) falha('modalidade', 'Escolha o tipo de publicação.');
  const inst = ctx.instituicao;
  if (!inst) falha('instituicao', 'Escolha a instituição.');
  let titular = null, regime = null, plantao = d.plantao ? copia(d.plantao) : null;

  if (mod.de === 'medico') {
    if (ator.tipo !== 'medico') falha('permissao', 'Só o médico titular pode publicar este plantão.');
    titular = ator.id;
    const m = ctx.medico(titular), v = ctx.vinculo(titular);
    if (!m?.verificacoes?.crm?.em || m.crm_situacao !== 'ativo') falha('crm', 'Seu CRM precisa ser conferido antes de publicar.');
    regime = v?.regime || d.regime;
    if (!REGIMES[regime]) falha('regime', 'Informe seu tipo de vínculo com a instituição.');
    barrar(avaliarModalidade({ modalidade: d.modalidade, regime, instituicao: inst }));
    if (d.escala_id) {
      const e = ctx.agenda(titular).find((x) => x.id === d.escala_id);
      if (!e || e.instituicao_id !== inst.id) falha('escala', 'Este plantão não está na sua escala.');
      if (ctx.ativas.some((o) => o.escala_id === d.escala_id && !FINAIS.includes(o.estado) && o.estado !== 'concluido')) falha('duplicado', 'Este plantão já está em outra negociação.');
      const base = { inicio: e.inicio, fim: e.fim, setor: e.setor, especialidade: e.especialidade, tipo: e.tipo || 'presencial' };
      if (d.modalidade === 'parcial') {
        plantao = { ...base, inicio: d.plantao?.inicio, fim: d.plantao?.fim };
        validarPlantao(plantao, agora);
        if (new Date(plantao.inicio) < new Date(e.inicio) || new Date(plantao.fim) > new Date(e.fim)) falha('data', 'A parte escolhida precisa estar dentro do seu plantão.');
        if (+new Date(plantao.inicio) === +new Date(e.inicio) && +new Date(plantao.fim) === +new Date(e.fim)) falha('data', 'Para ceder o plantão inteiro, use o repasse.');
      } else plantao = base;
    } else if (inst.participante) falha('escala', 'Escolha um plantão que esteja na sua escala nesta instituição.');
  } else {
    if (ator.tipo !== 'coordenacao' || !ator.instituicoes?.includes(inst.id)) falha('permissao', 'Só a coordenação verificada da instituição publica esta vaga.');
    if (!inst.participante) falha('instituicao', 'A instituição ainda não participa da Medicaralia.');
    if (!ator.mfa) falha('mfa', 'Confirme o segundo fator de acesso para publicar.');
    if (d.modalidade === 'sobreaviso' && plantao) plantao.tipo = 'sobreaviso';
  }
  if (d.modalidade === 'recrutamento') {
    if (!plantao?.especialidade) falha('especialidade', 'Informe a especialidade.');
    plantao = { especialidade: plantao.especialidade, setor: plantao.setor || '' };
  } else {
    validarPlantao(plantao, agora);
    plantao = { tipo: 'presencial', setor: '', ...plantao, inicio: iso(plantao.inicio), fim: iso(plantao.fim) };
    if (d.modalidade === 'fixo') { plantao.repete = ['semanal', 'quinzenal', 'mensal'].includes(d.plantao.repete) ? d.plantao.repete : 'semanal'; plantao.vezes = Math.min(Math.max(+d.plantao.vezes || 4, 2), 52); }
  }
  const valor = validarValor(d.valor_centavos);
  if (d.modalidade === 'permuta' && valor) falha('valor', 'Troca simples não envolve dinheiro. Use a troca com diferença.');
  if (mod.dinheiro && !valor) falha('valor', 'Informe o valor combinado.');
  const id = ctx.novoId();
  const op = {
    id, protocolo: novoProtocolo(inst.uf || 'BR', agora.getFullYear()), codigo: codigo(16), modalidade: d.modalidade, estado: 'rascunho', versao: 1, rev: 0,
    instituicao_id: inst.id, instituicao_nome: inst.nome, uf: inst.uf, cidade: inst.cidade, titular_id: titular, titular_regime: regime, substituto_id: null, escala_id: d.escala_id || null,
    plantao, contrapartida: null, valor_centavos: valor, pagador: valor ? (mod.dinheiro ? 'titular' : 'instituicao') : null, valor_publico: !!d.valor_publico && mod.de === 'instituicao',
    observacao: texto(d.observacao, false), publicado_em: null, criado_em: iso(agora), interessados: [], propostas: [], aceites: {}, autorizacao: null, assinaturas: [],
    documento: null, presenca: null, liquidacao: null, ocorrencias: [], criado_por: ator.id,
  };
  const r = novoResultado(op, ctx);
  r.evento('criada', { modalidade: op.modalidade });
  op.estado = transitar(op.estado, 'publicar');
  op.publicado_em = iso(agora);
  r.evento('publicada', {});
  return r.fim();
}

function novoResultado(op, ctx) {
  const eventos = [], efeitos = [], avisos = [];
  return {
    op, efeitos, avisos,
    evento: (tipo, dados) => eventos.push({ operacao_id: op.id, em: iso(ctx.agora), ator: ctx.ator.id, ator_tipo: ctx.ator.tipo, tipo, versao: op.versao, dados: dados || {} }),
    avisar: (para, txt) => { if (para) avisos.push({ para, operacao_id: op.id, texto: txt, em: iso(ctx.agora) }); },
    fim: () => { op.rev += 1; return { op, eventos, efeitos, avisos }; },
  };
}

function limparAcordo(op) {
  op.versao += 1; op.aceites = {}; op.autorizacao = null; op.assinaturas = []; op.documento = null;
}
const agendaSem = (ctx, id, fora) => ctx.agenda(id).filter((x) => !fora.includes(x.id));

/* Confere de novo as regras dos dois lados. Roda no aceite, na autorização e na formalização. */
export function conferirPartes(op, ctx, subId = op.substituto_id) {
  const inst = ctx.instituicao, contraId = op.contrapartida?.escala_id, out = [];
  if (MODALIDADES[op.modalidade].de === 'medico') out.push(...avaliarModalidade({ modalidade: op.modalidade, regime: op.titular_regime, instituicao: inst }));
  const base = { instituicao: inst, modalidade: op.modalidade };
  for (const o of ocorrencias(op.plantao)) {
    out.push(...avaliarSubstituto({ ...base, medico: ctx.medico(subId), vinculo: ctx.vinculo(subId), agenda: agendaSem(ctx, subId, [contraId]), plantao: o }, +ctx.agora));
  }
  if (op.contrapartida) {
    out.push(...avaliarSubstituto({ ...base, medico: ctx.medico(op.titular_id), vinculo: ctx.vinculo(op.titular_id), agenda: agendaSem(ctx, op.titular_id, [op.escala_id]), plantao: op.contrapartida }, +ctx.agora)
      .map((x) => ({ ...x, texto: 'No plantão recebido em troca: ' + x.texto })));
  }
  const vistos = new Set();
  return out.filter((x) => !vistos.has(x.texto) && vistos.add(x.texto));
}

export const ACOES = {
  interesse(op, d, ctx, r) {
    const { ator } = ctx;
    if (ator.tipo !== 'medico') falha('permissao', 'Só médicos podem demonstrar interesse.');
    if (ator.id === op.titular_id) falha('permissao', 'Este plantão já é seu.');
    if (!['publicado', 'em_negociacao'].includes(op.estado)) falha('transicao', 'Esta publicação não recebe mais interessados.');
    if (op.interessados.some((i) => i.medico_id === ator.id && i.ativo)) falha('duplicado', 'Você já demonstrou interesse.');
    if (op.modalidade !== 'recrutamento') barrar(conferirPartes({ ...op, contrapartida: null }, ctx, ator.id));
    else barrar(avaliarSubstituto({ medico: ctx.medico(ator.id), vinculo: ctx.vinculo(ator.id), agenda: [], plantao: op.plantao, instituicao: ctx.instituicao, modalidade: op.modalidade }, +ctx.agora).filter((x) => x.codigo !== 'equipe'));
    op.interessados = op.interessados.filter((i) => i.medico_id !== ator.id).concat({ medico_id: ator.id, em: iso(ctx.agora), ativo: true });
    if (op.estado === 'publicado' && op.modalidade !== 'recrutamento') op.estado = transitar(op.estado, 'negociar');
    r.evento('interesse', {});
    r.avisar(op.titular_id || 'inst:' + op.instituicao_id, 'Há um novo interessado no seu plantão.');
  },
  retirar_interesse(op, d, ctx, r) {
    const i = op.interessados.find((x) => x.medico_id === ctx.ator.id && x.ativo);
    if (!i) falha('permissao', 'Você não está nesta negociação.');
    if (op.substituto_id === ctx.ator.id) falha('transicao', 'O acordo já foi aceito. Peça o cancelamento.');
    i.ativo = false;
    op.propostas.forEach((p) => { if (p.medico_id === ctx.ator.id && p.estado === 'aberta') p.estado = 'retirada'; });
    r.evento('interesse_retirado', {});
  },
  /* Proposta estruturada. Vale para um interessado e pode partir de qualquer um dos lados. */
  propor(op, d, ctx, r) {
    const pp = papel(op, ctx.ator), A = ladoA(op);
    const med = pp === A ? d.medico_id : ctx.ator.id;
    if (op.modalidade === 'recrutamento') falha('modalidade', 'Vaga na equipe não usa proposta. A coordenação habilita o médico.');
    if (pp !== A && !['interessado', 'substituto'].includes(pp)) falha('permissao', 'Você não participa desta negociação.');
    if (!op.interessados.some((i) => i.medico_id === med && i.ativo)) falha('permissao', 'Escolha um médico interessado.');
    if (op.estado !== 'em_negociacao') falha('transicao', 'Os termos já foram aceitos. Reabra a negociação para mudar.');
    const mod = MODALIDADES[op.modalidade];
    const t = { valor_centavos: validarValor(d.valor_centavos ?? op.valor_centavos), contrapartida: null };
    if (op.modalidade === 'permuta') t.valor_centavos = null;
    if (mod.dinheiro && !t.valor_centavos) falha('valor', 'Informe o valor combinado.');
    if (op.modalidade.startsWith('permuta')) {
      const e = ctx.agenda(med).find((x) => x.id === d.contrapartida_id);
      if (!e || e.instituicao_id !== op.instituicao_id) falha('contrapartida', 'Escolha o plantão que será dado em troca, na mesma instituição.');
      if (new Date(e.inicio) <= ctx.agora) falha('data', 'O plantão dado em troca já passou.');
      if (ctx.ativas.some((o) => o.id !== op.id && (o.escala_id === e.id || o.contrapartida?.escala_id === e.id))) falha('duplicado', 'O plantão dado em troca está em outra negociação.');
      t.contrapartida = { escala_id: e.id, inicio: e.inicio, fim: e.fim, setor: e.setor, especialidade: e.especialidade, tipo: e.tipo || 'presencial' };
    }
    barrar(conferirPartes({ ...op, ...t }, ctx, med));
    op.propostas.forEach((p) => { if (p.medico_id === med && p.estado === 'aberta') p.estado = 'substituida'; });
    const prop = { id: ctx.novoId(), medico_id: med, de: pp === A ? A : 'candidato', ...t, observacao: texto(d.observacao, false), estado: 'aberta', em: iso(ctx.agora) };
    op.propostas.push(prop);
    r.evento('proposta', { proposta: prop.id });
    r.avisar(pp === A ? med : (op.titular_id || 'inst:' + op.instituicao_id), 'Você recebeu uma proposta.');
  },
  recusar(op, d, ctx, r) {
    const p = op.propostas.find((x) => x.id === d.proposta_id && x.estado === 'aberta');
    if (!p) falha('proposta', 'Esta proposta não está mais aberta.');
    const eu = papel(op, ctx.ator) === ladoA(op) ? ladoA(op) : 'candidato';
    if (eu === 'candidato' && p.medico_id !== ctx.ator.id) falha('permissao', 'Esta proposta não é sua.');
    p.estado = eu === p.de ? 'retirada' : 'recusada';
    r.evento('proposta_' + p.estado, { proposta: p.id });
  },
  /* Só o outro lado aceita. O aceite fecha o acordo preliminar, que ainda depende da instituição. */
  aceitar(op, d, ctx, r) {
    const p = op.propostas.find((x) => x.id === d.proposta_id && x.estado === 'aberta'), A = ladoA(op);
    if (!p) falha('proposta', 'Esta proposta não está mais aberta.');
    const pp = papel(op, ctx.ator);
    const eu = pp === A ? A : (p.medico_id === ctx.ator.id ? 'candidato' : null);
    if (!eu) falha('permissao', 'Esta proposta não é sua.');
    if (eu === p.de) falha('permissao', 'Quem propôs precisa esperar a resposta do outro lado.');
    if (ctx.ativas.some((o) => o.id !== op.id && op.escala_id && o.escala_id === op.escala_id)) falha('duplicado', 'Este plantão já está em outra negociação.');
    Object.assign(op, { substituto_id: p.medico_id, valor_centavos: p.valor_centavos, contrapartida: p.contrapartida, pagador: p.valor_centavos ? (MODALIDADES[op.modalidade].dinheiro ? 'titular' : 'instituicao') : null });
    barrar(conferirPartes(op, ctx));
    p.estado = 'aceita';
    op.propostas.forEach((x) => { if (x.estado === 'aberta') x.estado = 'encerrada'; });
    op.estado = transitar(op.estado, 'acordar');
    const em = iso(ctx.agora);
    op.aceites = { [A]: { em, versao: op.versao }, substituto: { em, versao: op.versao } };
    r.evento('acordo_preliminar', { proposta: p.id });
    r.avisar('inst:' + op.instituicao_id, 'Um acordo espera a decisão da coordenação.');
    r.avisar(op.titular_id, 'Acordo preliminar fechado. Ele só vale depois da autorização da instituição.');
    r.avisar(op.substituto_id, 'Acordo preliminar fechado. Ele só vale depois da autorização da instituição.');
  },
  reabrir(op, d, ctx, r) {
    const pp = papel(op, ctx.ator);
    if (!['titular', 'substituto', 'coordenacao'].includes(pp)) falha('permissao', 'Você não participa desta operação.');
    op.estado = transitar(op.estado, op.estado === 'em_analise' ? 'devolver' : 'reabrir');
    const motivo = texto(d.motivo);
    limparAcordo(op); op.substituto_id = null; op.contrapartida = null;
    r.evento('reaberta', { motivo, versao_nova: op.versao });
    op.interessados.forEach((i) => i.ativo && r.avisar(i.medico_id, 'A negociação foi reaberta. É preciso aceitar os termos de novo.'));
    r.avisar(op.titular_id, 'A negociação foi reaberta. É preciso aceitar os termos de novo.');
  },
  rejeitar(op, d, ctx, r) {
    exigirCoordenacao(op, ctx);
    op.estado = transitar(op.estado, 'rejeitar');
    r.evento('nao_autorizada', { motivo: texto(d.motivo) });
    [op.titular_id, op.substituto_id].forEach((x) => r.avisar(x, 'A instituição não autorizou. A escala continua como estava.'));
  },
  async autorizar(op, d, ctx, r) {
    exigirCoordenacao(op, ctx);
    const avisos = conferirPartes(op, ctx);
    barrar(avisos);
    const rg = { ...REGRAS_PADRAO, ...ctx.instituicao.regras };
    const v = ctx.vinculo(op.substituto_id);
    if (!v?.habilitado) falha('habilitacao', 'Habilite o médico nesta instituição antes de autorizar.');
    const faltam = (new Date(op.plantao.inicio) - ctx.agora) / 3600000;
    if (faltam < rg.antecedencia_horas && op.modalidade !== 'emergencial' && !String(d.justificativa || '').trim()) falha('antecedencia', `Faltam menos de ${rg.antecedencia_horas} horas. Escreva uma justificativa.`);
    op.estado = transitar(op.estado, 'autorizar');
    op.autorizacao = { por: ctx.ator.id, em: iso(ctx.agora), versao: op.versao, justificativa: texto(d.justificativa, false), avisos: avisos.map((x) => x.texto), base: rg.base_normativa || null };
    r.evento('autorizada', { avisos: avisos.map((x) => x.codigo) });
    op.estado = transitar(op.estado, 'abrir_assinatura');
    op.documento = { codigo: op.codigo, versao: op.versao, termos_sha256: await sha256(canonico(termosDe(op, ctx.instituicao))), emitido_em: iso(ctx.agora), pdf_sha256: null };
    r.evento('documento_emitido', { termos_sha256: op.documento.termos_sha256 });
    signatarios(op, ctx.instituicao).forEach((s) => r.avisar(s.papel === 'coordenacao' ? 'inst:' + op.instituicao_id : s.id, 'A instituição autorizou. Falta assinar o documento.'));
  },
  /* Guarda o hash do PDF emitido, uma única vez por versão. */
  registrar_pdf(op, d, ctx, r) {
    if (!op.documento || op.estado !== 'assinando') falha('transicao', 'Não há documento para registrar.');
    if (!/^[0-9a-f]{64}$/.test(d.pdf_sha256 || '')) falha('hash', 'Hash inválido.');
    if (op.documento.pdf_sha256) { if (op.documento.pdf_sha256 !== d.pdf_sha256) falha('hash', 'O documento desta versão já foi emitido.'); return; }
    op.documento.pdf_sha256 = d.pdf_sha256;
    r.evento('pdf_registrado', { pdf_sha256: d.pdf_sha256 });
  },
  assinar(op, d, ctx, r) {
    if (op.estado !== 'assinando') falha('transicao', 'O documento não está aberto para assinatura.');
    const pp = papel(op, ctx.ator);
    if (pp === 'coordenacao') exigirCoordenacao(op, ctx);
    const alvo = signatarios(op, ctx.instituicao).find((s) => s.papel === pp);
    if (!alvo) falha('permissao', 'Você não assina este documento.');
    if (op.assinaturas.some((a) => a.papel === pp && a.estado !== 'recusada')) falha('duplicado', 'Sua assinatura já foi recebida.');
    if (d.metodo === 'demonstracao') { if (!ctx.demonstracao) falha('metodo', 'Assinatura de demonstração não existe em operação real.'); }
    else {
      if (!['govbr', 'icp_brasil'].includes(d.metodo)) falha('metodo', 'Use gov.br ou certificado ICP-Brasil.');
      if (!d.evidencia?.contem_original || !d.evidencia?.tem_assinatura) falha('arquivo', 'O arquivo não é o documento emitido com uma assinatura digital.');
    }
    const nivel = d.metodo === 'icp_brasil' ? 'qualificada' : d.metodo === 'govbr' ? 'avancada' : 'demonstracao';
    const min = { ...REGRAS_PADRAO, ...ctx.instituicao?.regras }.assinatura_minima;
    if (nivel !== 'demonstracao' && NIVEIS_ASSINATURA[nivel] < NIVEIS_ASSINATURA[min]) falha('nivel', 'A instituição exige certificado ICP-Brasil.');
    op.assinaturas.push({ papel: pp, signatario: ctx.ator.id, metodo: d.metodo, nivel, versao: op.versao, arquivo_sha256: d.arquivo_sha256 || null, em: iso(ctx.agora), estado: d.metodo === 'demonstracao' ? 'conferida' : 'recebida', conferida_por: null });
    r.evento('assinatura_recebida', { papel: pp, metodo: d.metodo, nivel });
    tentarFormalizar(op, ctx, r);
  },
  /* Pessoa responsável abre o arquivo no validador do ITI e registra o resultado. Nunca automático sem provedor. */
  conferir_assinatura(op, d, ctx, r) {
    if (ctx.ator.tipo !== 'admin' || !ctx.ator.mfa) falha('permissao', 'Só a equipe de conferência registra o resultado da validação.');
    const a = op.assinaturas.find((x) => x.papel === d.papel && x.estado === 'recebida');
    if (!a) falha('assinatura', 'Não há assinatura esperando conferência.');
    a.estado = d.valida ? 'conferida' : 'recusada'; a.conferida_por = ctx.ator.id; a.conferida_em = iso(ctx.agora); a.relatorio = texto(d.relatorio);
    r.evento('assinatura_' + a.estado, { papel: a.papel });
    if (!d.valida) r.avisar(a.papel === 'coordenacao' ? 'inst:' + op.instituicao_id : a.signatario, 'Sua assinatura não passou na conferência. Envie o arquivo de novo.');
    tentarFormalizar(op, ctx, r);
  },
  /* Só quem trabalhou registra a presença: o titular substituído nunca assina o plantão do colega. */
  iniciar(op, d, ctx, r) {
    if (papel(op, ctx.ator) !== 'substituto') falha('permissao', 'Só quem assumiu o plantão registra a presença.');
    const ini = +new Date(op.plantao.inicio), t = +ctx.agora;
    if (t < ini - 3600000) falha('horario', 'O registro abre uma hora antes do início.');
    if (t > +new Date(op.plantao.fim)) falha('horario', 'O horário deste plantão já terminou. Fale com a coordenação.');
    op.estado = transitar(op.estado, 'iniciar');
    op.presenca = { entrada: iso(ctx.agora), saida: null, por: ctx.ator.id };
    r.evento('presenca', {});
    r.avisar('inst:' + op.instituicao_id, 'O médico substituto registrou presença.');
  },
  encerrar(op, d, ctx, r) {
    const pp = papel(op, ctx.ator);
    if (pp === 'coordenacao') exigirCoordenacao(op, ctx); else if (pp !== 'substituto') falha('permissao', 'Só quem trabalhou ou a coordenação encerra o plantão.');
    op.estado = transitar(op.estado, 'encerrar');
    op.presenca.saida = iso(ctx.agora);
    if (op.valor_centavos) op.liquidacao = { estado: 'a_pagar', valor_centavos: op.valor_centavos, pagador: op.pagador };
    r.evento('encerrada', {});
  },
  registrar_ausencia(op, d, ctx, r) {
    exigirCoordenacao(op, ctx);
    if (ctx.agora < new Date(op.plantao.inicio)) falha('horario', 'O plantão ainda não começou.');
    op.estado = transitar(op.estado, 'registrar_ausencia');
    r.evento('ausencia', { motivo: texto(d.motivo) });
    [op.titular_id, op.substituto_id].forEach((x) => r.avisar(x, 'A coordenação registrou ausência neste plantão.'));
  },
  /* O dinheiro corre fora da plataforma. Aqui fica só o que cada lado declarou. */
  informar_pagamento(op, d, ctx, r) {
    const pp = papel(op, ctx.ator);
    if (op.liquidacao?.estado !== 'a_pagar') falha('transicao', 'Não há pagamento em aberto.');
    if (pp !== (op.pagador === 'instituicao' ? 'coordenacao' : 'titular')) falha('permissao', 'Só quem paga informa o pagamento.');
    op.liquidacao.estado = 'informado'; op.liquidacao.informado_em = iso(ctx.agora);
    r.evento('pagamento_informado', {}); r.avisar(op.substituto_id, 'O pagamento foi informado. Confirme se recebeu.');
  },
  confirmar_pagamento(op, d, ctx, r) {
    if (papel(op, ctx.ator) !== 'substituto') falha('permissao', 'Só quem recebe confirma o pagamento.');
    if (op.liquidacao?.estado !== 'informado') falha('transicao', 'O pagamento ainda não foi informado.');
    op.liquidacao.estado = 'confirmado'; op.liquidacao.confirmado_em = iso(ctx.agora);
    r.evento('pagamento_confirmado', {});
  },
  preencher(op, d, ctx, r) {
    exigirCoordenacao(op, ctx);
    if (op.modalidade !== 'recrutamento') falha('modalidade', 'Use a autorização para este tipo de publicação.');
    op.estado = transitar(op.estado, 'preencher'); r.evento('vaga_encerrada', {});
  },
  arquivar(op, d, ctx, r) {
    if (!['coordenacao', 'admin', 'sistema'].includes(papel(op, ctx.ator))) falha('permissao', 'Só a coordenação arquiva.');
    if (op.liquidacao && op.liquidacao.estado !== 'confirmado') falha('liquidacao', 'Há pagamento sem confirmação.');
    op.estado = transitar(op.estado, 'arquivar'); r.evento('arquivada', {});
  },
  cancelar(op, d, ctx, r) {
    const pp = papel(op, ctx.ator);
    if (!['titular', 'substituto', 'coordenacao', 'admin'].includes(pp)) falha('permissao', 'Você não pode cancelar esta operação.');
    if (pp === 'coordenacao') exigirCoordenacao(op, ctx);
    op.estado = transitar(op.estado, 'cancelar');
    r.evento('cancelada', { motivo: texto(d.motivo) });
    [op.titular_id, op.substituto_id].forEach((x) => r.avisar(x, 'A operação foi cancelada. A escala continua como estava.'));
  },
  /* Depois de formalizada, só a coordenação desfaz, e o plantão volta ao titular. */
  revogar(op, d, ctx, r) {
    exigirCoordenacao(op, ctx);
    if (ctx.agora >= new Date(op.plantao.inicio)) falha('horario', 'O plantão já começou. Abra uma ocorrência.');
    op.estado = transitar(op.estado, 'revogar');
    r.evento('revogada', { motivo: texto(d.motivo) });
    r.efeitos.push({ tipo: 'desfazer', operacao_id: op.id });
    [op.titular_id, op.substituto_id].forEach((x) => r.avisar(x, 'A coordenação revogou a substituição. O plantão voltou ao titular.'));
  },
  disputar(op, d, ctx, r) {
    if (!['titular', 'substituto', 'coordenacao'].includes(papel(op, ctx.ator))) falha('permissao', 'Você não participa desta operação.');
    op.antes_da_disputa = op.estado;
    op.estado = transitar(op.estado, 'disputar');
    op.ocorrencias.push({ id: ctx.novoId(), por: ctx.ator.id, em: iso(ctx.agora), texto: texto(d.motivo), estado: 'aberta' });
    r.evento('ocorrencia_aberta', {});
    r.avisar('admin', 'Nova ocorrência para analisar.');
  },
  resolver_disputa(op, d, ctx, r) {
    if (ctx.ator.tipo !== 'admin' || !ctx.ator.mfa) falha('permissao', 'Só a equipe responsável encerra a ocorrência.');
    const oc = op.ocorrencias.find((x) => x.estado === 'aberta');
    transitar(op.estado, 'resolver_disputa');
    oc.estado = 'encerrada'; oc.decisao = texto(d.decisao); oc.encerrada_em = iso(ctx.agora);
    op.estado = op.antes_da_disputa; delete op.antes_da_disputa;
    r.evento('ocorrencia_encerrada', { decisao: oc.decisao });
    [op.titular_id, op.substituto_id].forEach((x) => r.avisar(x, 'A ocorrência foi encerrada.'));
  },
  /* Silêncio não autoriza: sem decisão até o início do plantão, o pedido expira e a escala não muda. */
  expirar(op, d, ctx, r) {
    if (ctx.ator.tipo !== 'sistema') falha('permissao', 'Ação do sistema.');
    if (!op.plantao.inicio || ctx.agora < new Date(op.plantao.inicio)) falha('horario', 'Ainda há prazo.');
    op.estado = transitar(op.estado, 'expirar'); r.evento('expirada', {});
    [op.titular_id, op.substituto_id].forEach((x) => r.avisar(x, 'O prazo acabou sem formalização. A escala continua como estava.'));
  },
};

export function signatarios(op, instituicao) {
  const r = { ...REGRAS_PADRAO, ...(instituicao?.regras || {}) }, out = [];
  if (op.titular_id) out.push({ papel: 'titular', id: op.titular_id });
  out.push({ papel: 'substituto', id: op.substituto_id });
  if (r.coordenacao_assina || !op.titular_id) out.push({ papel: 'coordenacao', id: null });
  return out;
}
function tentarFormalizar(op, ctx, r) {
  const ok = signatarios(op, ctx.instituicao).every((s) => op.assinaturas.some((a) => a.papel === s.papel && a.estado === 'conferida' && a.versao === op.versao));
  if (!ok) return;
  if (!op.autorizacao || op.autorizacao.versao !== op.versao) falha('autorizacao', 'Falta a autorização da instituição para estes termos.');
  if (op.plantao.inicio && ctx.agora >= new Date(op.plantao.inicio)) falha('horario', 'O plantão já começou. A substituição não pode mais ser formalizada.');
  barrar(conferirPartes(op, ctx));
  op.estado = transitar(op.estado, 'formalizar');
  op.formalizado_em = iso(ctx.agora);
  r.evento('formalizada', { termos_sha256: op.documento.termos_sha256 });
  if (op.modalidade === 'parcial') r.efeitos.push({ tipo: 'dividir', operacao_id: op.id, escala_id: op.escala_id, para: op.substituto_id, inicio: op.plantao.inicio, fim: op.plantao.fim });
  else if (op.escala_id) r.efeitos.push({ tipo: 'transferir', operacao_id: op.id, escala_id: op.escala_id, de: op.titular_id, para: op.substituto_id });
  else ocorrencias(op.plantao).forEach((p) => r.efeitos.push({ tipo: 'incluir', operacao_id: op.id, medico_id: op.substituto_id, instituicao_id: op.instituicao_id, plantao: p }));
  if (op.contrapartida) r.efeitos.push({ tipo: 'transferir', operacao_id: op.id, escala_id: op.contrapartida.escala_id, de: op.substituto_id, para: op.titular_id });
  [op.titular_id, op.substituto_id, 'inst:' + op.instituicao_id].forEach((x) => r.avisar(x, 'Substituição formalizada. A escala foi atualizada.'));
}

export async function executar(opAtual, acao, d, ctx) {
  const f = Object.hasOwn(ACOES, acao) ? ACOES[acao] : null;
  if (!f) falha('acao', 'Ação desconhecida.');
  if (d?.rev !== undefined && d.rev !== opAtual.rev) falha('conflito', 'Esta operação mudou enquanto você olhava. Atualize e tente de novo.');
  const op = copia(opAtual), r = novoResultado(op, ctx);
  await f(op, d || {}, ctx, r);
  return r.fim();
}

/* Aplica os efeitos numa escala em memória. O servidor faz o mesmo em SQL, dentro da transação. */
export function aplicarEfeitos(escala, efeitos, novoId) {
  let e = escala.map((x) => ({ ...x }));
  const ocupado = (m, x, fora) => e.some((y) => y.medico_id === m && !fora.includes(y.id) && sobrepoe(x, y));
  const saindo = efeitos.filter((f) => f.tipo === 'transferir').map((f) => f.escala_id);
  for (const f of efeitos) {
    if (f.tipo === 'transferir') {
      const x = e.find((y) => y.id === f.escala_id);
      if (!x || x.medico_id !== f.de) falha('conflito', 'A escala mudou. Atualize e tente de novo.');
      if (ocupado(f.para, x, saindo)) falha('conflito', 'O substituto já tem plantão nesse horário.');
      Object.assign(x, { medico_id: f.para, origem: f.operacao_id, veio_de: f.de });
    } else if (f.tipo === 'dividir') {
      const x = e.find((y) => y.id === f.escala_id), dono = x.medico_id;
      const parte = { ...x, id: novoId(), medico_id: f.para, inicio: f.inicio, fim: f.fim, origem: f.operacao_id, parte_de: x.id, veio_de: dono, base_inicio: x.inicio, base_fim: x.fim };
      const depois = new Date(f.fim) < new Date(x.fim) ? { ...x, id: novoId(), inicio: f.fim, parte_de: x.id, origem: f.operacao_id } : null;
      if (new Date(f.inicio) > new Date(x.inicio)) x.fim = f.inicio; else e = e.filter((y) => y.id !== x.id);
      if (ocupado(f.para, parte, [])) falha('conflito', 'O substituto já tem plantão nesse horário.');
      e.push(parte); if (depois) e.push(depois);
    } else if (f.tipo === 'incluir') {
      const novo = { id: novoId(), medico_id: f.medico_id, instituicao_id: f.instituicao_id, origem: f.operacao_id, inicio: f.plantao.inicio, fim: f.plantao.fim, setor: f.plantao.setor, especialidade: f.plantao.especialidade, tipo: f.plantao.tipo };
      if (ocupado(f.medico_id, novo, [])) falha('conflito', 'O médico já tem plantão nesse horário.');
      e.push(novo);
    } else if (f.tipo === 'desfazer') {
      const daqui = e.filter((y) => y.origem === f.operacao_id);
      if (!daqui.length) falha('conflito', 'Este plantão já passou por outra operação. Revogue a mais recente primeiro.');
      const cedida = daqui.find((y) => y.parte_de);
      if (cedida) {
        const parte = daqui.find((y) => y.base_inicio), base = e.find((y) => y.id === parte.parte_de);
        const todas = base ? [base, ...daqui] : daqui, soma = todas.reduce((t, y) => t + (new Date(y.fim) - new Date(y.inicio)), 0);
        if (todas.some((y) => y !== parte && y.medico_id !== parte.veio_de) || soma !== new Date(parte.base_fim) - new Date(parte.base_inicio)) falha('conflito', 'Parte deste plantão já passou por outra operação.');
        e = e.filter((y) => !todas.includes(y));
        const { base_inicio, base_fim, veio_de, parte_de, origem, ...resto } = parte;
        e.push({ ...resto, id: parte_de, medico_id: veio_de, inicio: base_inicio, fim: base_fim, origem: null });
      } else e = e.filter((y) => y.origem !== f.operacao_id || y.veio_de).map((y) => (y.origem === f.operacao_id ? { ...y, medico_id: y.veio_de, origem: null, veio_de: null } : y));
    }
  }
  return e;
}

/* O que aparece para quem não participa: sem nome, sem CRM, sem valor privado. */
export function vistaPublica(op) {
  return {
    id: op.id, modalidade: op.modalidade, estado: op.estado, instituicao_id: op.instituicao_id, instituicao_nome: op.instituicao_nome, uf: op.uf, cidade: op.cidade,
    plantao: op.plantao, valor_centavos: op.valor_publico ? op.valor_centavos : null, observacao: op.observacao, publicado_em: op.publicado_em, interessados: op.interessados.filter((i) => i.ativo).length, resumida: true,
  };
}
/* A coordenação vê os termos fechados, nunca a conversa privada nem propostas descartadas. */
export function vistaCoordenacao(op) {
  const c = copia(op);
  if (MODALIDADES[op.modalidade].de === 'medico') { c.propostas = []; c.interessados = c.interessados.map((i) => ({ ...i })).filter((i) => i.medico_id === op.substituto_id); }
  return c;
}
/* Cada interessado só vê a própria conversa e as próprias propostas. */
export function vistaInteressado(op, medicoId) {
  const c = copia(op);
  c.propostas = c.propostas.filter((p) => p.medico_id === medicoId);
  c.interessados = c.interessados.filter((i) => i.medico_id === medicoId);
  if (op.substituto_id !== medicoId) { c.substituto_id = null; c.contrapartida = null; c.documento = null; c.assinaturas = []; c.autorizacao = null; c.aceites = {}; }
  return c;
}
export function vistaPara(op, ator) {
  const p = papel(op, ator);
  if (p === 'admin' || p === 'sistema' || p === 'titular') return copia(op);
  if (p === 'coordenacao') return vistaCoordenacao(op);
  if (p === 'substituto' || p === 'interessado') return vistaInteressado(op, ator.id);
  return ['publicado', 'em_negociacao'].includes(op.estado) ? vistaPublica(op) : null;
}

/* Consulta pública por código. Separa cada afirmação e não expõe CPF, valor nem conversa. */
export function vistaVerificacao(op, instituicao, nome) {
  if (!op.documento) return null;
  const valido = ['formalizado', 'em_execucao', 'concluido', 'arquivado', 'em_disputa', 'ausencia'].includes(op.estado);
  return {
    codigo: op.codigo, protocolo: op.protocolo, emitido_em: op.documento.emitido_em, versao: op.versao, modalidade: MODALIDADES[op.modalidade].nome,
    instituicao: instituicao?.nome || op.instituicao_nome, plantao: { inicio: op.plantao.inicio, fim: op.plantao.fim, especialidade: op.plantao.especialidade },
    integridade: { termos_sha256: op.documento.termos_sha256, pdf_sha256: op.documento.pdf_sha256 },
    assinaturas: signatarios(op, instituicao).map((s) => { const a = op.assinaturas.find((x) => x.papel === s.papel && x.estado !== 'recusada'); return { papel: s.papel, nome: s.papel === 'coordenacao' ? null : nome(s.id), estado: a ? a.estado : 'pendente', nivel: a?.nivel || null }; }),
    autorizacao: op.autorizacao ? { em: op.autorizacao.em } : null, situacao: op.estado, valido, formalizado_em: op.formalizado_em || null,
  };
}
