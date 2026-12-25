/* Caminho de uma operação. Só as transições listadas aqui existem. */
export const ESTADOS = {
  rascunho: 'Rascunho', publicado: 'Publicado', em_negociacao: 'Em negociação', em_analise: 'Com a coordenação',
  autorizado: 'Autorizado', assinando: 'Aguardando assinaturas', formalizado: 'Formalizado', em_execucao: 'Em andamento',
  concluido: 'Concluído', arquivado: 'Arquivado', rejeitado: 'Não autorizado', cancelado: 'Cancelado', expirado: 'Prazo encerrado',
  revogado: 'Revogado', em_disputa: 'Em análise de ocorrência', ausencia: 'Ausência registrada',
};
export const FINAIS = ['arquivado', 'rejeitado', 'cancelado', 'expirado', 'revogado'];
export const TRILHO = ['publicado', 'em_negociacao', 'em_analise', 'assinando', 'formalizado', 'em_execucao', 'concluido'];

/* acao: [estados de origem, destino] */
export const TRANSICOES = {
  publicar: [['rascunho'], 'publicado'],
  negociar: [['publicado'], 'em_negociacao'],
  acordar: [['publicado', 'em_negociacao'], 'em_analise'],
  devolver: [['em_analise'], 'em_negociacao'],
  reabrir: [['autorizado', 'assinando'], 'em_negociacao'],
  rejeitar: [['em_analise'], 'rejeitado'],
  preencher: [['publicado', 'em_negociacao'], 'concluido'],
  autorizar: [['em_analise'], 'autorizado'],
  abrir_assinatura: [['autorizado'], 'assinando'],
  formalizar: [['assinando'], 'formalizado'],
  iniciar: [['formalizado'], 'em_execucao'],
  encerrar: [['em_execucao'], 'concluido'],
  registrar_ausencia: [['formalizado'], 'ausencia'],
  arquivar: [['concluido', 'ausencia'], 'arquivado'],
  cancelar: [['rascunho', 'publicado', 'em_negociacao', 'em_analise', 'autorizado', 'assinando'], 'cancelado'],
  expirar: [['publicado', 'em_negociacao', 'em_analise', 'autorizado', 'assinando'], 'expirado'],
  revogar: [['formalizado'], 'revogado'],
  disputar: [['formalizado', 'em_execucao', 'concluido', 'ausencia'], 'em_disputa'],
  resolver_disputa: [['em_disputa'], 'concluido'],
};
export function transitar(estado, acao) {
  const t = TRANSICOES[acao];
  if (!t || !t[0].includes(estado)) {
    const e = new Error(`Não é possível fazer isso agora: a operação está em "${ESTADOS[estado] || estado}".`);
    e.codigo = 'transicao';
    throw e;
  }
  return t[1];
}
