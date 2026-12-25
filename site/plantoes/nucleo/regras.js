/* Regras do Medicaralia Plantões. Fonte única: o site e o servidor usam este mesmo arquivo.
   Princípio: na dúvida jurídica, bloqueia e explica. Ver docs/plantoes/conformidade.md. */

export const REGIMES = {
  estatutario: 'Servidor público estatutário',
  empregado_publico: 'Empregado público (CLT)',
  temporario: 'Contratado temporário (público)',
  clt_privado: 'CLT em instituição privada',
  clt_os: 'CLT em organização social',
  pj: 'Pessoa jurídica',
  cooperado: 'Cooperado',
  credenciado: 'Credenciado pelo poder público',
  terceirizado: 'Vinculado a empresa terceirizada',
  autonomo: 'Autônomo',
  avulso: 'Plantonista avulso',
};

export const MODALIDADES = {
  permuta: { nome: 'Troca de plantões', curto: 'Troca', de: 'medico', dinheiro: false, texto: 'Dois médicos trocam seus plantões, sem dinheiro.' },
  permuta_compensada: { nome: 'Troca com diferença em dinheiro', curto: 'Troca com diferença', de: 'medico', dinheiro: true, texto: 'Troca em que os médicos combinam uma diferença de valor.' },
  repasse_institucional: { nome: 'Repasse pago pela instituição', curto: 'Repasse', de: 'medico', dinheiro: false, texto: 'Você libera o plantão e a instituição paga quem trabalhou.' },
  repasse_remunerado: { nome: 'Repasse pago pelo colega', curto: 'Repasse entre médicos', de: 'medico', dinheiro: true, texto: 'Outro médico assume e você combina a remuneração com ele.' },
  parcial: { nome: 'Cobertura de parte do plantão', curto: 'Cobertura parcial', de: 'medico', dinheiro: false, texto: 'Outro médico cobre algumas horas do seu plantão.' },
  emergencial: { nome: 'Cobertura urgente', curto: 'Urgente', de: 'instituicao', dinheiro: false, texto: 'A instituição precisa cobrir uma falta ou imprevisto.' },
  extra: { nome: 'Plantão extra', curto: 'Extra', de: 'instituicao', dinheiro: false, texto: 'Novo horário remunerado pela instituição.' },
  fixo: { nome: 'Plantão fixo', curto: 'Fixo', de: 'instituicao', dinheiro: false, texto: 'Vaga que se repete toda semana, quinzena ou mês.' },
  sobreaviso: { nome: 'Sobreaviso', curto: 'Sobreaviso', de: 'instituicao', dinheiro: false, texto: 'Médico disponível à distância, chamado se precisar.' },
  recrutamento: { nome: 'Vaga na equipe', curto: 'Vaga', de: 'instituicao', dinheiro: false, texto: 'Entrada em equipe, banco de plantonistas ou corpo clínico.' },
};

/* sim      = permitida, sempre com autorização da instituição
   contrato = só se a instituição ativar e indicar a norma ou o contrato que permite
   juridico = desligada até haver parecer de advogado
   nao      = bloqueada */
const M = (permuta, permuta_compensada, repasse_institucional, repasse_remunerado, parcial) =>
  ({ permuta, permuta_compensada, repasse_institucional, repasse_remunerado, parcial });
export const MATRIZ = {
  estatutario: M('contrato', 'nao', 'contrato', 'nao', 'contrato'),
  empregado_publico: M('contrato', 'nao', 'contrato', 'nao', 'contrato'),
  temporario: M('contrato', 'nao', 'contrato', 'nao', 'contrato'),
  clt_privado: M('sim', 'juridico', 'sim', 'juridico', 'contrato'),
  clt_os: M('sim', 'juridico', 'sim', 'juridico', 'contrato'),
  pj: M('sim', 'contrato', 'sim', 'contrato', 'contrato'),
  cooperado: M('sim', 'contrato', 'sim', 'contrato', 'contrato'),
  credenciado: M('contrato', 'juridico', 'contrato', 'juridico', 'contrato'),
  terceirizado: M('contrato', 'juridico', 'contrato', 'juridico', 'contrato'),
  autonomo: M('sim', 'contrato', 'sim', 'contrato', 'contrato'),
  avulso: M('sim', 'contrato', 'sim', 'contrato', 'contrato'),
};
const PESO = { sim: 0, contrato: 1, juridico: 2, nao: 3 };

export const REGRAS_PADRAO = {
  modalidades: ['permuta', 'repasse_institucional', 'emergencial', 'extra', 'fixo', 'sobreaviso', 'recrutamento'],
  base_normativa: '',
  mesma_equipe: true,
  mesma_especialidade: true,
  antecedencia_horas: 12,
  max_horas_seguidas: 24,
  descanso_minimo_horas: 11,
  assinatura_minima: 'avancada',
  coordenacao_assina: true,
  aprovacao_automatica: false,
  aprovacao_automatica_por: null,
};

export const NIVEIS_ASSINATURA = { aceite: 0, avancada: 1, qualificada: 2 };

/* Situação de uma modalidade para um regime e uma natureza de instituição. */
export function situacao(regime, modalidade, natureza) {
  const mod = MODALIDADES[modalidade];
  if (!mod) return 'nao';
  if (mod.de === 'instituicao') return 'sim';
  let s = (MATRIZ[regime] || {})[modalidade] || 'nao';
  /* Dinheiro entre médicos dentro de serviço público: nunca abaixo de "juridico". */
  if (mod.dinheiro && natureza === 'publica' && PESO[s] < PESO.juridico) s = 'juridico';
  return s;
}

const H = 3600000;
const horas = (a, b) => (new Date(b) - new Date(a)) / H;
export const sobrepoe = (a, b) => new Date(a.inicio) < new Date(b.fim) && new Date(b.inicio) < new Date(a.fim);

/* Junta plantões encostados (menos de 1h entre eles) e devolve a maior sequência que contém o novo. */
export function sequenciaCom(novo, outros) {
  let ini = +new Date(novo.inicio), fim = +new Date(novo.fim), mudou = true;
  const resto = outros.map((p) => [+new Date(p.inicio), +new Date(p.fim)]);
  while (mudou) {
    mudou = false;
    for (let i = resto.length - 1; i >= 0; i--) {
      const [a, b] = resto[i];
      if (a <= fim + H && b >= ini - H) { ini = Math.min(ini, a); fim = Math.max(fim, b); resto.splice(i, 1); mudou = true; }
    }
  }
  return (fim - ini) / H;
}
function menorDescanso(novo, outros) {
  let d = Infinity;
  for (const p of outros) {
    if (sobrepoe(novo, p)) continue;
    const h = new Date(p.inicio) >= new Date(novo.fim) ? horas(novo.fim, p.inicio) : horas(p.fim, novo.inicio);
    if (h >= 1) d = Math.min(d, h);
  }
  return d;
}

export function verificado(medico, chave, agora = Date.now()) {
  const v = medico?.verificacoes?.[chave];
  return !!(v && v.em && (!v.validade || new Date(v.validade) > agora));
}

const bloq = (codigo, texto) => ({ nivel: 'bloqueio', codigo, texto });
const aviso = (codigo, texto) => ({ nivel: 'aviso', codigo, texto });

/* A modalidade pode ser publicada por este titular nesta instituição? */
export function avaliarModalidade({ modalidade, regime, instituicao }) {
  const r = { ...REGRAS_PADRAO, ...(instituicao?.regras || {}) }, mod = MODALIDADES[modalidade], out = [];
  if (!mod) return [bloq('modalidade', 'Modalidade desconhecida.')];
  const s = situacao(regime, modalidade, instituicao?.natureza);
  if (s === 'nao') out.push(bloq('regime', `${mod.nome} não é permitida para ${(REGIMES[regime] || 'este vínculo').toLowerCase()}.`));
  if (s === 'juridico') out.push(bloq('juridico', `${mod.nome} está desligada para este vínculo até haver validação jurídica.`));
  if (!out.length && instituicao?.participante) {
    if (!r.modalidades.includes(modalidade)) out.push(bloq('instituicao', 'A instituição não aceita esta modalidade.'));
    else if (s === 'contrato' && !r.base_normativa.trim()) out.push(bloq('base', 'A instituição ainda não indicou a norma ou o contrato que permite esta modalidade.'));
  }
  if (!out.length && !instituicao?.participante) {
    if (s === 'contrato' || mod.dinheiro) out.push(bloq('base', 'Esta modalidade só abre depois que a instituição participar e indicar a norma ou o contrato que permite.'));
    else out.push(aviso('externa', 'A instituição ainda não participa. O pedido fica pendente até um responsável verificado autorizar.'));
  }
  return out;
}

/* O candidato pode assumir este horário? ctx: medico, vinculo, agenda, plantao, especialidade, instituicao, modalidade, titularVinculo */
export function avaliarSubstituto(ctx, agora = Date.now()) {
  const { medico, vinculo, agenda = [], plantao, instituicao, modalidade } = ctx;
  const r = { ...REGRAS_PADRAO, ...(instituicao?.regras || {}) }, out = [];
  if (!verificado(medico, 'identidade', agora)) out.push(bloq('identidade', 'Identidade ainda não conferida.'));
  if (!verificado(medico, 'crm', agora) || medico.crm_situacao !== 'ativo') out.push(bloq('crm', 'CRM não conferido, vencido ou sem situação regular.'));
  if (medico.uf_crm && instituicao?.uf && !(medico.ufs?.length ? medico.ufs : [medico.uf_crm]).includes(instituicao.uf)) out.push(bloq('uf', `É preciso ter CRM ativo em ${instituicao.uf}.`));
  const generalista = ['Clínica médica', 'Clínica geral', 'Emergência'].includes(plantao.especialidade);
  const temEsp = (medico.especialidades || []).includes(plantao.especialidade);
  if (r.mesma_especialidade && !temEsp && !generalista) out.push(bloq('especialidade', `Este plantão exige ${plantao.especialidade} registrada (RQE).`));
  const habil = vinculo && vinculo.habilitado && (!vinculo.habilitado_ate || new Date(vinculo.habilitado_ate) > agora);
  const deMedico = MODALIDADES[modalidade]?.de === 'medico';
  if (deMedico && r.mesma_equipe && !habil) out.push(bloq('equipe', 'Só médicos já habilitados nesta instituição podem assumir.'));
  else if (!habil) out.push(aviso('habilitacao', 'A instituição precisa habilitar você antes de autorizar.'));
  if (deMedico && vinculo) {
    const s = situacao(vinculo.regime, modalidade, instituicao?.natureza);
    if (s === 'nao' || s === 'juridico') out.push(bloq('regime', `Seu vínculo (${REGIMES[vinculo.regime]}) não permite esta modalidade.`));
  }
  if (agenda.some((p) => sobrepoe(p, plantao))) out.push(bloq('conflito', 'Há outro plantão nesse horário.'));
  else if (plantao.tipo !== 'sobreaviso') {
    const presenciais = agenda.filter((p) => p.tipo !== 'sobreaviso');
    const seq = sequenciaCom(plantao, presenciais);
    if (seq > r.max_horas_seguidas) out.push(bloq('jornada', `Somaria ${Math.round(seq)} horas seguidas. O limite aqui é ${r.max_horas_seguidas}.`));
    const d = menorDescanso(plantao, presenciais);
    if (d < r.descanso_minimo_horas) out.push(aviso('descanso', `Restariam só ${Math.round(d)} horas de descanso entre plantões.`));
  }
  return out;
}

export const bloqueios = (lista) => lista.filter((x) => x.nivel === 'bloqueio');

/* Conteúdo que não pode circular no chat nem nas observações. */
export function filtrarTexto(texto) {
  const t = String(texto || '');
  if (!t.trim()) return 'Escreva a mensagem.';
  if (t.length > 1000) return 'Use até 1.000 caracteres.';
  if (/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/.test(t)) return 'Não envie CPF pelo chat.';
  if (/\b(prontu[aá]rio|leito\s*\d+|paciente\s+[A-ZÀ-Ú][a-zà-ú]+\s+[A-ZÀ-Ú])/.test(t)) return 'Não compartilhe dados de pacientes aqui.';
  return '';
}

/* Tarifas. Percentual sobre honorário médico existe só como estrutura e nasce desligado. */
export const FLAGS = {
  operacoes_reais: false,
  pagamento_na_plataforma: false,
  tarifa_percentual: false,
  assinatura_icp_integrada: false,
  consulta_crm_automatica: false,
};
export function calcularTarifa(politica, { valor_centavos = 0 } = {}, flags = FLAGS) {
  if (politica.tipo === 'percentual') {
    if (!flags.tarifa_percentual) throw new Error('Tarifa percentual desligada: depende de parecer jurídico e ético.');
    return Math.round(valor_centavos * politica.percentual / 100);
  }
  return politica.valor_centavos || 0;
}
