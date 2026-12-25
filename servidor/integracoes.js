/* Integrações externas. Todas nascem desligadas e recusam de forma clara: nenhuma finge sucesso. */
export class Desligada extends Error { constructor(m) { super(m); this.codigo = 'integracao_desligada'; } }

/* Contrato de assinatura integrada (VIDaaS, Bird ID, Certisign, Soluti).
   solicitar({ pdf, sha256, signatario }) → { referencia }    consultar(referencia) → { estado, pdf }
   Só vale "conferida" depois de validar no próprio PDF: PAdES, cadeia ICP-Brasil, revogação, carimbo do tempo e
   titular do certificado. Nunca receber nem guardar senha, PIN ou chave do médico. */
export const assinatura = { nome: 'desligada', async solicitar() { throw new Desligada('Nenhum provedor de assinatura contratado. Use o envio do PDF assinado.'); }, async consultar() { throw new Desligada('Nenhum provedor de assinatura contratado.'); } };

/* Contrato de cobrança da tarifa da plataforma (Asaas, Pagar.me, Stripe, Mercado Pago).
   Cobra só o serviço da Medicaralia. O honorário médico nunca passa por aqui. */
export const pagamento = { nome: 'desligado', async cobrar() { throw new Desligada('Cobrança desligada: depende de empresa, conta e contrato.'); } };

/* CRM: hoje a conferência é manual, na busca pública do CFM. O CFM oferece um serviço próprio (Resolução CFM 2.309/2022)
   que exige contratação e chave. Sem a chave, nada é consultado. */
export const crm = { nome: 'manual', async consultar() { throw new Desligada('Conferência manual em portal.cfm.org.br/busca-medicos.'); } };

/* CNES: dados abertos do Ministério da Saúde. Serve para preencher o cadastro; não prova quem responde pela unidade. */
export async function consultarCnes(codigo, buscar = fetch) {
  if (!/^\d{7}$/.test(codigo)) throw new Error('O CNES tem 7 números.');
  const r = await buscar(`https://apidadosabertos.saude.gov.br/cnes/estabelecimentos/${codigo}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('CNES não encontrado ou serviço fora do ar.');
  const j = await r.json(); return { cnes: codigo, nome: j.nome_fantasia || j.nome_razao_social || '' };
}
