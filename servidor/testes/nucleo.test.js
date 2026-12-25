import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../site/plantoes/nucleo/regras.js';
import * as O from '../../site/plantoes/nucleo/operacoes.js';
import * as P from '../../site/plantoes/nucleo/prova.js';
import { TRANSICOES, ESTADOS, FINAIS, transitar } from '../../site/plantoes/nucleo/estados.js';
import { matriz } from '../../site/plantoes/nucleo/qr.js';
import { gerarPdf } from '../../site/plantoes/nucleo/documento.js';

const AGORA = new Date('2027-01-04T12:00:00Z'), d = (dia, h) => new Date(Date.UTC(2027, 0, dia, h + 3)).toISOString();
const ok = { em: '2026-12-01', validade: '2027-12-01' };
export function mundo(extra = {}) {
  let n = 0; const med = (id, esp = ['Clínica médica']) => ({ id, nome: 'Dr. ' + id, crm: '00000' + id.length, uf_crm: 'RJ', crm_situacao: 'ativo', especialidades: esp, verificacoes: { identidade: ok, crm: ok } });
  const m = { medicos: { ana: med('ana'), bia: med('bia'), caio: med('caio') }, regime: { ana: 'clt_privado', bia: 'clt_privado', caio: 'pj' }, inst: { id: 'h1', nome: 'Hospital Teste', uf: 'RJ', cidade: 'Rio', natureza: 'privada', participante: true, regras: {} }, ops: [], t: AGORA,
    escala: [{ id: 'e1', medico_id: 'ana', instituicao_id: 'h1', inicio: d(10, 7), fim: d(10, 19), setor: 'PS', especialidade: 'Clínica médica' }, { id: 'e2', medico_id: 'bia', instituicao_id: 'h1', inicio: d(12, 7), fim: d(12, 19), setor: 'PS', especialidade: 'Clínica médica' }], ...extra };
  m.novoId = () => 'n' + ++n;
  m.ctx = (tipo, id, o = {}) => ({ ator: { tipo, id, instituicoes: tipo === 'coordenacao' ? ['h1'] : [], mfa: true, ...o }, agora: m.t, flags: R.FLAGS, instituicao: m.inst, novoId: m.novoId, demonstracao: true,
    medico: (i) => m.medicos[i], vinculo: (i) => (m.regime[i] ? { regime: m.regime[i], habilitado: true } : null), agenda: (i) => m.escala.filter((e) => e.medico_id === i), ativas: m.ops.filter((x) => !FINAIS.includes(x.estado)) });
  m.criar = async (dados, c = m.ctx('medico', 'ana')) => { const r = await O.criar(dados, c); m.ops.push(r.op); return r.op; };
  m.faz = async (op, acao, dados, c) => { const r = await O.executar(op, acao, dados, c); if (r.efeitos.length) m.escala = O.aplicarEfeitos(m.escala, r.efeitos, m.novoId); m.ops = m.ops.map((x) => (x.id === op.id ? r.op : x)); m.ult = r; return r.op; };
  m.A = m.ctx.bind(m, 'medico', 'ana'); m.B = m.ctx.bind(m, 'medico', 'bia'); m.C = m.ctx.bind(m, 'coordenacao', 'coord');
  m.acordo = async (dados = { modalidade: 'repasse_institucional', escala_id: 'e1' }, prop = {}) => { let op = await m.criar(dados); op = await m.faz(op, 'interesse', {}, m.B()); op = await m.faz(op, 'propor', prop, m.B()); return m.faz(op, 'aceitar', { proposta_id: op.propostas.at(-1).id }, m.A()); };
  m.assinado = async (...a) => { let op = await m.acordo(...a); op = await m.faz(op, 'autorizar', {}, m.C()); for (const c of [m.A(), m.B(), m.C()]) op = await m.faz(op, 'assinar', { metodo: 'demonstracao' }, c); return op; };
  return m;
}
const erro = (cod) => (e) => { assert.equal(e.codigo, cod, e.message); return true; };
const dono = (m, id) => m.escala.find((e) => e.id === id)?.medico_id;

test('caminho completo troca a escala só na formalização', async () => {
  const m = mundo(); let op = await m.acordo();
  assert.equal(op.estado, 'em_analise'); assert.equal(dono(m, 'e1'), 'ana');
  op = await m.faz(op, 'autorizar', {}, m.C()); assert.equal(op.estado, 'assinando'); assert.equal(dono(m, 'e1'), 'ana');
  op = await m.faz(op, 'assinar', { metodo: 'demonstracao' }, m.A()); op = await m.faz(op, 'assinar', { metodo: 'demonstracao' }, m.B()); assert.equal(op.estado, 'assinando');
  op = await m.faz(op, 'assinar', { metodo: 'demonstracao' }, m.C()); assert.equal(op.estado, 'formalizado'); assert.equal(dono(m, 'e1'), 'bia');
  m.t = new Date(d(10, 7));
  await assert.rejects(m.faz(op, 'iniciar', {}, m.A()), erro('permissao'));
  op = await m.faz(op, 'iniciar', {}, m.B()); op = await m.faz(op, 'encerrar', {}, m.B()); op = await m.faz(op, 'arquivar', {}, m.C()); assert.equal(op.estado, 'arquivado');
});
test('sem autorização não há troca, e silêncio expira', async () => {
  const m = mundo(); let op = await m.acordo();
  await assert.rejects(m.faz(op, 'autorizar', {}, m.A()), erro('permissao'));
  await assert.rejects(m.faz(op, 'autorizar', {}, m.ctx('coordenacao', 'x', { instituicoes: ['h2'] })), erro('permissao'));
  await assert.rejects(m.faz(op, 'autorizar', {}, m.ctx('coordenacao', 'x', { mfa: false })), erro('mfa'));
  await assert.rejects(m.faz(op, 'assinar', { metodo: 'demonstracao' }, m.A()), erro('transicao'));
  m.t = new Date(d(10, 8)); op = await m.faz(op, 'expirar', {}, m.ctx('sistema', 'relogio')); assert.equal(op.estado, 'expirado'); assert.equal(dono(m, 'e1'), 'ana');
});
test('instituição fora da plataforma nunca autoriza', async () => {
  const m = mundo(); m.inst = { ...m.inst, participante: false }; m.escala = [];
  let op = await m.criar({ modalidade: 'permuta', regime: 'clt_privado', plantao: { inicio: d(10, 7), fim: d(10, 19), especialidade: 'Clínica médica' } });
  await assert.rejects(m.criar({ modalidade: 'repasse_remunerado', valor_centavos: 100000, regime: 'pj', plantao: { inicio: d(10, 7), fim: d(10, 19), especialidade: 'Clínica médica' } }), () => true);
  op = { ...op, estado: 'em_analise', substituto_id: 'bia' }; await assert.rejects(m.faz(op, 'autorizar', {}, m.C()), erro('instituicao'));
});
test('troca move os dois plantões e a revogação desfaz', async () => {
  const m = mundo(); let op = await m.assinado({ modalidade: 'permuta', escala_id: 'e1' }, { contrapartida_id: 'e2' });
  assert.deepEqual([dono(m, 'e1'), dono(m, 'e2')], ['bia', 'ana']);
  op = await m.faz(op, 'revogar', { motivo: 'Erro na escala' }, m.C()); assert.deepEqual([dono(m, 'e1'), dono(m, 'e2')], ['ana', 'bia']);
});
test('cobertura parcial divide o plantão e volta inteiro na revogação', async () => {
  const m = mundo(); m.inst.regras = { modalidades: ['parcial'], base_normativa: 'Norma 1' };
  let op = await m.assinado({ modalidade: 'parcial', escala_id: 'e1', plantao: { inicio: d(10, 10), fim: d(10, 14) } });
  assert.deepEqual(m.escala.filter((e) => e.inicio < d(11, 0)).sort((a, b) => a.inicio.localeCompare(b.inicio)).map((e) => [e.medico_id, e.inicio, e.fim]), [['ana', d(10, 7), d(10, 10)], ['bia', d(10, 10), d(10, 14)], ['ana', d(10, 14), d(10, 19)]]);
  await m.faz(op, 'revogar', { motivo: 'Erro na escala' }, m.C());
  assert.deepEqual(m.escala.filter((e) => e.inicio < d(11, 0)).map((e) => [e.id, e.medico_id, e.inicio, e.fim]), [['e1', 'ana', d(10, 7), d(10, 19)]]);
});
test('revogação é recusada se o plantão já foi para outra operação', () => {
  assert.throws(() => O.aplicarEfeitos([{ id: 'e1', medico_id: 'caio', origem: 'op2', veio_de: 'bia' }], [{ tipo: 'desfazer', operacao_id: 'op1' }]), erro('conflito'));
});
test('mudar termos invalida autorização e assinaturas', async () => {
  const m = mundo(); let op = await m.acordo(); op = await m.faz(op, 'autorizar', {}, m.C()); op = await m.faz(op, 'assinar', { metodo: 'demonstracao' }, m.A());
  op = await m.faz(op, 'reabrir', { motivo: 'Mudou o horário' }, m.B());
  assert.equal(op.versao, 2); assert.equal(op.autorizacao, null); assert.equal(op.assinaturas.length, 0); assert.equal(op.documento, null); assert.equal(op.estado, 'em_negociacao');
});
test('quem propõe não aceita a própria proposta', async () => {
  const m = mundo(); let op = await m.criar({ modalidade: 'repasse_institucional', escala_id: 'e1' }); op = await m.faz(op, 'interesse', {}, m.B()); op = await m.faz(op, 'propor', {}, m.B());
  await assert.rejects(m.faz(op, 'aceitar', { proposta_id: op.propostas[0].id }, m.B()), erro('permissao'));
});
test('dinheiro entre médicos é bloqueado para servidor e fica desligado para CLT', async () => {
  for (const g of ['estatutario', 'empregado_publico', 'temporario']) for (const x of ['repasse_remunerado', 'permuta_compensada']) assert.equal(R.situacao(g, x, 'publica'), 'nao');
  assert.equal(R.situacao('clt_privado', 'repasse_remunerado', 'privada'), 'juridico'); assert.equal(R.situacao('pj', 'repasse_remunerado', 'publica'), 'juridico'); assert.equal(R.situacao('pj', 'repasse_remunerado', 'privada'), 'contrato');
  const m = mundo(); m.inst.regras = { modalidades: Object.keys(R.MODALIDADES), base_normativa: 'x' };
  await assert.rejects(m.criar({ modalidade: 'repasse_remunerado', escala_id: 'e1', valor_centavos: 100000 }), erro('juridico'));
});
test('todo regime tem situação definida para todas as modalidades entre médicos', () => {
  for (const g of Object.keys(R.REGIMES)) for (const [k, x] of Object.entries(R.MODALIDADES)) if (x.de === 'medico') assert.ok(R.MATRIZ[g][k], g + ' ' + k);
});
test('conflito, jornada, CRM vencido, estado e equipe barram o substituto', async () => {
  const m = mundo(), base = (e) => ({ medico: m.medicos.bia, vinculo: { regime: 'clt_privado', habilitado: true }, agenda: [], plantao: m.escala[0], instituicao: m.inst, modalidade: 'repasse_institucional', ...e });
  const cods = (e) => R.avaliarSubstituto(base(e), +AGORA).map((x) => x.codigo);
  assert.deepEqual(cods({}), []);
  assert.deepEqual(cods({ agenda: [{ inicio: d(10, 18), fim: d(10, 23) }] }), ['conflito']);
  assert.deepEqual(cods({ agenda: [{ inicio: d(9, 7), fim: d(9, 19) }, { inicio: d(9, 19), fim: d(10, 7) }] }), ['jornada']);
  assert.deepEqual(cods({ agenda: [{ inicio: d(9, 19), fim: d(10, 2) }] }), ['descanso']);
  assert.deepEqual(cods({ medico: { ...m.medicos.bia, verificacoes: { identidade: ok, crm: { em: '2025-01-01', validade: '2026-01-01' } } } }), ['crm']);
  assert.deepEqual(cods({ medico: { ...m.medicos.bia, uf_crm: 'SP' } }), ['uf']); assert.deepEqual(cods({ vinculo: null }), ['equipe']);
  assert.deepEqual(cods({ plantao: { ...m.escala[0], especialidade: 'Pediatria' } }), ['especialidade']);
});
test('o mesmo plantão não entra em duas negociações', async () => {
  const m = mundo(); await m.criar({ modalidade: 'repasse_institucional', escala_id: 'e1' });
  await assert.rejects(m.criar({ modalidade: 'permuta', escala_id: 'e1' }), erro('duplicado')); await assert.rejects(m.criar({ modalidade: 'permuta', escala_id: 'e2' }), erro('escala'));
});
test('assinatura real exige o arquivo emitido, conferência humana e nível mínimo', async () => {
  const m = mundo(); let op = await m.acordo(); op = await m.faz(op, 'autorizar', {}, m.C()); const real = (c) => ({ ...c, demonstracao: false }), ev = { contem_original: true, tem_assinatura: true };
  await assert.rejects(m.faz(op, 'assinar', { metodo: 'demonstracao' }, real(m.A())), erro('metodo'));
  await assert.rejects(m.faz(op, 'assinar', { metodo: 'govbr', evidencia: { contem_original: false, tem_assinatura: true } }, real(m.A())), erro('arquivo'));
  for (const c of [m.A(), m.B(), m.C()]) op = await m.faz(op, 'assinar', { metodo: 'govbr', evidencia: ev }, real(c));
  assert.equal(op.estado, 'assinando'); const adm = m.ctx('admin', 'adm');
  op = await m.faz(op, 'conferir_assinatura', { papel: 'titular', valida: false, relatorio: 'Assinatura inválida' }, adm); op = await m.faz(op, 'assinar', { metodo: 'govbr', evidencia: ev }, real(m.A()));
  for (const p of ['titular', 'substituto', 'coordenacao']) op = await m.faz(op, 'conferir_assinatura', { papel: p, valida: true, relatorio: 'Aprovado no ITI' }, adm);
  assert.equal(op.estado, 'formalizado');
  const m2 = mundo(); m2.inst.regras = { assinatura_minima: 'qualificada' }; let o2 = await m2.acordo(); o2 = await m2.faz(o2, 'autorizar', {}, m2.C()); await assert.rejects(m2.faz(o2, 'assinar', { metodo: 'govbr', evidencia: ev }, real(m2.A())), erro('nivel'));
});
test('plantão fixo cria as repetições e a vaga exige médico habilitado', async () => {
  const m = mundo(); let op = await m.criar({ modalidade: 'fixo', plantao: { inicio: d(15, 7), fim: d(15, 19), especialidade: 'Clínica médica', repete: 'semanal', vezes: 4 }, valor_centavos: 120000, valor_publico: true }, m.C());
  op = await m.faz(op, 'interesse', {}, m.B()); op = await m.faz(op, 'propor', {}, m.B()); op = await m.faz(op, 'aceitar', { proposta_id: op.propostas[0].id }, m.C()); op = await m.faz(op, 'autorizar', {}, m.C());
  op = await m.faz(op, 'assinar', { metodo: 'demonstracao' }, m.B()); op = await m.faz(op, 'assinar', { metodo: 'demonstracao' }, m.C());
  assert.equal(op.estado, 'formalizado'); assert.equal(m.escala.filter((e) => e.origem === op.id).length, 4);
  assert.deepEqual(O.ocorrencias({ inicio: '2027-01-31T10:00:00Z', fim: '2027-01-31T22:00:00Z', repete: 'mensal', vezes: 3 }).map((x) => x.inicio.slice(0, 10)), ['2027-01-31', '2027-03-31']);
});
test('visões não vazam nome, valor nem conversa', async () => {
  const m = mundo(); let op = await m.criar({ modalidade: 'repasse_institucional', escala_id: 'e1', valor_centavos: 90000 }); op = await m.faz(op, 'interesse', {}, m.B()); op = await m.faz(op, 'propor', {}, m.B());
  const pub = O.vistaPara(op, { tipo: 'medico', id: 'caio' }); assert.equal(pub.valor_centavos, null); assert.ok(!('titular_id' in pub) && !('propostas' in pub));
  assert.equal(O.vistaPara(op, { tipo: 'coordenacao', id: 'c', instituicoes: ['h1'] }).propostas.length, 0); assert.equal(O.vistaPara({ ...op, estado: 'em_analise' }, { tipo: 'medico', id: 'caio' }), null);
  const f = await mundo().assinado(), v = O.vistaVerificacao(f, m.inst, (i) => i); assert.equal(v.valido, true); assert.ok(!/centavos|cpf|propostas/i.test(JSON.stringify(v)));
});
test('conflito de versão, chat com dado sensível, tarifa e transições', async () => {
  const m = mundo(); const op = await m.criar({ modalidade: 'permuta', escala_id: 'e1' });
  await assert.rejects(m.faz(op, 'interesse', { rev: 99 }, m.B()), erro('conflito')); await assert.rejects(m.faz(op, 'constructor', {}, m.B()), erro('acao'));
  assert.ok(R.filtrarTexto('meu cpf 123.456.789-09')); assert.ok(R.filtrarTexto('ver leito 12')); assert.equal(R.filtrarTexto('Posso no dia 10, das 7h às 19h'), '');
  assert.throws(() => R.calcularTarifa({ tipo: 'percentual', percentual: 10 }, { valor_centavos: 1000 })); assert.equal(R.calcularTarifa({ tipo: 'fixa', valor_centavos: 990 }), 990);
  for (const [a, [de, para]] of Object.entries(TRANSICOES)) { assert.ok(ESTADOS[para]); for (const e of Object.keys(ESTADOS)) de.includes(e) ? assert.equal(transitar(e, a), para) : assert.throws(() => transitar(e, a)); }
});
test('trilha encadeada acusa alteração e PDF assinado é conferido', async () => {
  let a = P.GENESE; const t = []; for (let seq = 1; seq < 5; seq++) { const c = { seq, tipo: 'x' + seq }, hash = await P.elo(a, c); t.push({ ...c, anterior: a, hash }); a = hash; }
  assert.equal((await P.conferirTrilha(t)).integra, true); t[1].tipo = 'outro'; assert.deepEqual(await P.conferirTrilha(t), { integra: false, em: 2 });
  const m = mundo(), op = await m.assinado(), ps = { titular: { nome: 'Dra. Ana', crm: '1', uf: 'RJ' }, substituto: { nome: 'Dr. Bia', crm: '2', uf: 'RJ' } }, o = { base: 'https://medicaralia.com.br/verificar/', demonstracao: true };
  const p1 = await gerarPdf(op, m.inst, ps, o), p2 = await gerarPdf(op, m.inst, ps, o); assert.equal(await P.sha256(p1), await P.sha256(p2));
  const j = Buffer.concat([p1, Buffer.from('\n<</ByteRange [0 1 2 3]/Contents <00>>>')]); assert.deepEqual(P.conferirPdfAssinado(p1, j), { contem_original: true, tem_assinatura: true }); j[20] ^= 1; assert.equal(P.conferirPdfAssinado(p1, j).contem_original, false);
  assert.match(op.protocolo, /^MDP-2027-RJ-[2-9A-HJ-NP-Z]{6}$/); if (process.env.SAIDA) { const fs = await import('node:fs'); fs.writeFileSync(process.env.SAIDA + '/t.pdf', p1); fs.writeFileSync(process.env.SAIDA + '/qr.json', JSON.stringify(['a', 'https://medicaralia.com.br/verificar/#/ABCDEFGH23456789', 'x'.repeat(200)].map((x) => [x, matriz(x)]))); }
});
