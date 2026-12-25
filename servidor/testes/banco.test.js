/* Precisa de PG_TESTE apontando para um PostgreSQL vazio e descartável. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pg from 'pg';
import { SignJWT, generateKeyPair } from 'jose';
import { randomUUID } from 'node:crypto';
import { Servico } from '../servico.js';
import { criarApi, autenticador } from '../api.js';
import * as I from '../integracoes.js';
import { FLAGS } from '../../site/plantoes/nucleo/regras.js';
import { conferirTrilha } from '../../site/plantoes/nucleo/prova.js';

const url = process.env.PG_TESTE, op = { skip: url ? false : 'sem PG_TESTE' };
const id = Object.fromEntries(['ana', 'bia', 'caio', 'coord1', 'coord2', 'adm', 'h1', 'h2'].map((k) => [k, randomUUID()]));
const u = (k, papel = 'medico', mfa = true) => ({ id: id[k], papel, mfa }), k = () => randomUUID();
const dia = (n, h) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); d.setUTCHours(h, 0, 0, 0); return d.toISOString(); };
const erro = (c) => (e) => { assert.equal(e.codigo, c, e.message); return true; };
let pool, s, n = 3;
const plantao = async (m, a = dia(++n, 10), b = null, h = 'h1') => (await pool.query("insert into escala (medico_id, instituicao_id, inicio, fim, especialidade, setor) values ($1,$2,$3,coalesce($4,$3::timestamptz + interval '12 hours'),'Clínica médica','PS') returning *", [id[m], id[h], a, b])).rows[0];
const dono = async (e) => (await pool.query('select medico_id from escala where id=$1', [e])).rows[0]?.medico_id;
const acordo = async (esc) => { let o = await s.criar(u('ana'), k(), { modalidade: 'repasse_institucional', instituicao_id: id.h1, escala_id: esc }); await s.executar(u('bia'), k(), o.id, 'interesse'); o = await s.executar(u('bia'), k(), o.id, 'propor', {}); return s.executar(u('ana'), k(), o.id, 'aceitar', { proposta_id: o.propostas[0].id }); };
const assinado = async (o, papel, quem) => { const b = await s.arquivo(quem, o.id, o.documento.pdf_sha256); return s.executar(quem, k(), o.id, 'assinar', { metodo: 'govbr', arquivo_base64: Buffer.concat([b, Buffer.from(`\n<</ByteRange [0 1 2 3]/Contents <00>/P (${papel})>>`)]).toString('base64') }); };
const formalizar = async (o) => { o = await s.executar(u('coord1', 'coordenacao'), k(), o.id, 'autorizar', {}); await assinado(o, 't', u('ana')); await assinado(o, 's', u('bia')); await assinado(o, 'c', u('coord1', 'coordenacao')); for (const papel of ['titular', 'substituto', 'coordenacao']) o = await s.executar(u('adm', 'admin'), k(), o.id, 'conferir_assinatura', { papel, valida: true, relatorio: 'Aprovado no ITI' }); return o; };

before(async () => {
  if (!url) return; pool = new pg.Pool({ connectionString: url, max: 20 });
  for (const f of ['001_base.sql', '002_isolamento.sql']) await pool.query(fs.readFileSync(new URL('../migracoes/' + f, import.meta.url), 'utf8'));
  const v = JSON.stringify({ identidade: { em: '2026-01-01' }, crm: { em: '2026-01-01' } });
  for (const [i, m] of ['ana', 'bia', 'caio'].entries()) await pool.query("insert into medicos (id,nome,crm,uf_crm,crm_situacao,especialidades,verificacoes) values ($1,$2,$3,'RJ','ativo','{Clínica médica}',$4)", [id[m], 'Dr. ' + m, '00000' + i, v]);
  for (const h of ['h1', 'h2']) await pool.query("insert into instituicoes (id,nome,uf,cidade,tipo,natureza,participante,verificada_em) values ($1,$2,'RJ','Rio','Hospital','privada',true,now())", [id[h], 'Hospital ' + h]);
  for (const [c, h] of [['coord1', 'h1'], ['coord2', 'h2']]) await pool.query("insert into coordenadores values ($1,$2,'Coord. teste','Coordenação',now(),$3)", [id[c], id[h], id.adm]);
  await pool.query('insert into administradores values ($1)', [id.adm]);
  for (const m of ['ana', 'bia', 'caio']) await pool.query("insert into vinculos values ($1,$2,'clt_privado',true)", [id[m], id.h1]);
  s = new Servico(pool, { flags: { ...FLAGS, operacoes_reais: true } });
});
after(() => pool?.end());

test('fechado por padrão', op, async () => { await assert.rejects(new Servico(pool).criar(u('ana'), k(), {}), erro('fechado')); });
test('caminho completo com PDF guardado, escala trocada e trilha íntegra', op, async () => {
  const e = await plantao('ana'); let o = await acordo(e.id); assert.equal(await dono(e.id), id.ana);
  o = await formalizar(o); assert.equal(o.estado, 'formalizado'); assert.equal(await dono(e.id), id.bia);
  const t = await s.trilha(u('ana'), o.id); assert.equal((await conferirTrilha(t)).integra, true); assert.ok(t.length >= 12);
  const v = await s.verificar(o.codigo); assert.equal(v.valido, true); assert.match(v.integridade.pdf_sha256, /^[0-9a-f]{64}$/); assert.equal(await s.verificar('A'.repeat(16)), null);
  o = await s.executar(u('coord1', 'coordenacao'), k(), o.id, 'revogar', { motivo: 'Escala refeita' }); assert.equal(await dono(e.id), id.ana); assert.equal((await s.verificar(o.codigo)).valido, false);
});
test('cobertura parcial divide e desfaz no banco', op, async () => {
  await pool.query(`update instituicoes set regras='{"modalidades":["parcial","repasse_institucional","permuta"],"base_normativa":"Norma 1"}' where id=$1`, [id.h1]);
  const e = await plantao('ana'), h = (x) => new Date(+e.inicio + x * 36e5).toISOString();
  let o = await s.criar(u('ana'), k(), { modalidade: 'parcial', instituicao_id: id.h1, escala_id: e.id, plantao: { inicio: h(3), fim: h(6) } });
  await s.executar(u('bia'), k(), o.id, 'interesse'); o = await s.executar(u('bia'), k(), o.id, 'propor', {}); o = await formalizar(await s.executar(u('ana'), k(), o.id, 'aceitar', { proposta_id: o.propostas[0].id }));
  const ver = async () => (await pool.query('select medico_id m, inicio, fim from escala where inicio >= $1 and fim <= $2 order by inicio', [e.inicio, e.fim])).rows.map((x) => [x.m, (x.inicio - e.inicio) / 36e5, (x.fim - e.inicio) / 36e5]);
  assert.deepEqual(await ver(), [[id.ana, 0, 3], [id.bia, 3, 6], [id.ana, 6, 12]]); await s.executar(u('coord1', 'coordenacao'), k(), o.id, 'revogar', { motivo: 'Refeito' }); assert.deepEqual(await ver(), [[id.ana, 0, 12]]);
});
test('dez pedidos ao mesmo tempo abrem uma negociação só', op, async () => {
  const e = await plantao('ana'), r = await Promise.allSettled(Array.from({ length: 10 }, () => s.criar(u('ana'), k(), { modalidade: 'repasse_institucional', instituicao_id: id.h1, escala_id: e.id })));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1); r.filter((x) => x.status === 'rejected').forEach((x) => assert.equal(x.reason.codigo, 'duplicado', x.reason.message));
});
test('repetir o mesmo pedido não repete a operação', op, async () => {
  const e = await plantao('ana'), c = k(), d = { modalidade: 'repasse_institucional', instituicao_id: id.h1, escala_id: e.id }, r = await Promise.all([1, 2, 3].map(() => s.criar(u('ana'), c, d))); assert.equal(new Set(r.map((x) => x.id)).size, 1);
});
test('duas decisões simultâneas: só uma vale', op, async () => {
  const o = await acordo((await plantao('ana')).id), r = await Promise.allSettled([s.executar(u('coord1', 'coordenacao'), k(), o.id, 'autorizar', {}), s.executar(u('coord1', 'coordenacao'), k(), o.id, 'rejeitar', { motivo: 'Sem cobertura' })]); assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
});
test('o banco recusa dois plantões do mesmo médico no mesmo horário', op, async () => { const e = await plantao('caio'); await assert.rejects(plantao('caio', e.inicio, null, 'h2'), /sem_plantao_simultaneo/); });
test('coordenação de outra instituição não vê nem decide', op, async () => {
  const o = await acordo((await plantao('ana')).id), x = u('coord2', 'coordenacao');
  await assert.rejects(s.executar(x, k(), o.id, 'autorizar', {}), erro('nao_encontrada')); assert.ok(!(await s.minhas(x)).some((y) => y.id === o.id)); assert.equal((await s.trilha(x, o.id)).length, 0);
  assert.equal(await s.tx(id.coord2, 'coordenacao', async (c) => (await c.query('select 1 from escala where instituicao_id=$1', [id.h1])).rowCount), 0);
  await assert.rejects(s.executar(u('coord1', 'coordenacao', false), k(), o.id, 'autorizar', {}), erro('mfa')); await assert.rejects(s.minhas(u('ana', 'coordenacao')), erro('permissao')); await assert.rejects(s.minhas(u('ana', 'admin')), erro('permissao'));
});
test('conversa é só das duas pontas, com histórico de edição', op, async () => {
  const o = await acordo((await plantao('ana')).id), m = await s.escrever(u('bia'), o.id, id.bia, 'Posso cobrir'); assert.equal((await s.mensagens(u('ana'), o.id, id.bia)).length, 1);
  for (const x of [u('caio'), u('coord1', 'coordenacao'), u('adm', 'admin')]) assert.equal((await s.mensagens(x, o.id, id.bia)).length, 0);
  await assert.rejects(s.escrever(u('caio'), o.id, id.bia, 'oi')); await assert.rejects(s.escrever(u('ana'), o.id, id.bia, 'CPF 123.456.789-09'), erro('texto'));
  await s.tx(id.bia, 'medico', (c) => c.query("update mensagens set texto='Posso cobrir sim' where id=$1", [m.id])); await assert.rejects(s.tx(id.ana, 'medico', (c) => c.query("update mensagens set texto='x' where id=$1", [m.id])));
  assert.equal((await pool.query('select texto_anterior t from mensagens_historico where mensagem_id=$1', [m.id])).rows[0].t, 'Posso cobrir');
  await s.tx(id.ana, 'medico', (c) => c.query('update mensagens set denunciada=true where id=$1', [m.id])); assert.equal((await s.mensagens(u('adm', 'admin'), o.id, id.bia)).length, 1);
});
test('ninguém se declara conferido, coordenador ou admin', op, async () => {
  const novo = randomUUID(), t = (q, v, papel = 'medico', quem = novo) => assert.rejects(s.tx(quem, papel, async (c) => { const r = await c.query(q, v); if (!r.rowCount) throw new Error('nada'); }));
  await t("insert into medicos (id,nome,crm,uf_crm,crm_situacao) values ($1,'X','9','RJ','ativo')", [novo]); await t("insert into coordenadores values ($1,$2,'x','x',now(),$1)", [novo, id.h1]); await t("insert into administradores values ($1)", [novo]);
  await t('update vinculos set habilitado=true where medico_id=$1', [id.ana], 'medico', id.ana); await t('update instituicoes set participante=true where id=$1', [id.h1], 'coordenacao', id.coord1); await t('update medicos set suspenso=false where id=$1', [id.ana], 'medico', id.ana);
  await t("select conferir_instituicao($1,true,'documento')", [id.h1], 'admin', id.ana); await s.tx(id.adm, 'admin', (c) => c.query("select conferir_instituicao($1,true,'contrato social')", [id.h1]));
});
test('cadastros passam pelas permissões do banco', op, async () => {
  const novo = randomUUID(), N = { id: novo, papel: 'medico', mfa: true }, C1 = u('coord1', 'coordenacao'), A = u('adm', 'admin');
  await s.cadastro(N, 'perfil.salvar', { nome: 'Novo Médico', crm: '777', uf_crm: 'RJ', especialidades: ['Clínica médica'] }); await s.cadastro(N, 'vinculo.pedir', { instituicao_id: id.h1, regime: 'pj' }); await s.cadastro(N, 'disponibilidade.salvar', { inicio: dia(90, 10), fim: dia(90, 22) });
  const hab = { medico_id: novo, instituicao_id: id.h1, habilitado: true }; await assert.rejects(s.cadastro(C1, 'vinculo.habilitar', hab), erro('crm')); await assert.rejects(s.cadastro(N, 'medico.conferir', { medico_id: novo, chave: 'crm', evidencia: 'eu mesmo' }), erro('permissao'));
  await s.cadastro(A, 'medico.conferir', { medico_id: novo, chave: 'crm', evidencia: 'Busca do CFM' }); await assert.rejects(s.cadastro(u('coord2', 'coordenacao'), 'vinculo.habilitar', hab), erro('permissao')); await assert.rejects(s.cadastro({ ...C1, mfa: false }, 'vinculo.habilitar', hab), erro('mfa')); await s.cadastro(C1, 'vinculo.habilitar', hab);
  const linha = 'crm;uf;data;inicio;fim;setor;especialidade\n777;RJ;10/03/2028;19:00;07:00;PS;Clínica médica', ruim = await s.cadastro(C1, 'escala.importar', { instituicao_id: id.h1, csv: linha + '\n777;RJ;10/03/2028;20:00;22:00;PS;Clínica médica' }); assert.equal(ruim.problemas.length, 1); assert.equal((await s.estado(N)).escala.length, 0);
  await s.cadastro(C1, 'escala.importar', { instituicao_id: id.h1, csv: linha }); const e = await s.estado(N); assert.equal(e.escala.length, 1); assert.deepEqual(e.medicos.map((m) => m.id), [novo]);
  const c = await s.estado(C1); assert.ok(c.disponibilidades.some((x) => x.medico_id === novo)); assert.ok(!(await s.estado(u('coord2', 'coordenacao'))).medicos.some((m) => m.id === novo)); assert.ok((await s.estado(A)).medicos.length >= 4);
  await s.cadastro(C1, 'regras.salvar', { instituicao_id: id.h1, regras: { modalidades: ['permuta', 'inventada', 'repasse_institucional'], max_horas_seguidas: 999 } }); const rg = (await pool.query('select regras r from instituicoes where id=$1', [id.h1])).rows[0].r; assert.deepEqual([rg.modalidades, rg.max_horas_seguidas], [['permuta', 'repasse_institucional'], 24]);
});
test('auditoria não aceita alteração nem do dono do banco', op, async () => { await assert.rejects(pool.query("update eventos set hash=repeat('0',64)"), /auditoria/); await assert.rejects(pool.query('delete from eventos'), /auditoria/); await assert.rejects(pool.query('truncate eventos'), /auditoria/); });
test('prazo vencido expira sem mexer na escala', op, async () => { const e = await plantao('ana'), o = await acordo(e.id); const f = new Servico(pool, { flags: s.flags, relogio: () => new Date(+e.inicio + 1000) }); assert.ok(await f.expirar() >= 1); assert.equal((await s.minhas(u('ana'))).find((x) => x.id === o.id).estado, 'expirado'); assert.equal(await dono(e.id), id.ana); });
test('API: token, papel, erros e verificação pública', op, async () => {
  const { publicKey, privateKey } = await generateKeyPair('ES256'), tok = (sub, aal = 'aal2', p = 'plantoes') => new SignJWT({ aal }).setProtectedHeader({ alg: 'ES256' }).setSubject(sub).setIssuer('teste').setAudience(p).setExpirationTime('5m').sign(privateKey);
  const api = criarApi(s, autenticador({ emissor: 'teste', publico: 'plantoes', chaves: publicKey })); await new Promise((r) => api.listen(0, r)); const b = `http://localhost:${api.address().port}`;
  const f = async (c, t, o = {}) => { const r = await fetch(b + c, { ...o, headers: { ...(t && { authorization: 'Bearer ' + t }), 'x-papel': o.papel || 'medico', 'idempotency-key': k() } }); return [r.status, await r.json()]; };
  assert.equal((await f('/operacoes'))[0], 401); assert.equal((await f('/operacoes', await tok(id.ana, 'aal1', 'outro')))[0], 401); assert.equal((await f('/operacoes', await tok(id.ana)))[0], 200); assert.equal((await f('/operacoes', await tok(id.ana), { papel: 'admin' }))[0], 403);
  const e = await plantao('ana'), [st, o] = await f('/operacoes', await tok(id.ana), { method: 'POST', body: JSON.stringify({ modalidade: 'permuta', instituicao_id: id.h1, escala_id: e.id }) }); assert.equal(st, 201);
  const op2 = (await f('/oportunidades', await tok(id.caio)))[1].find((x) => x.id === o.id); assert.ok(op2 && !('titular_id' in op2)); assert.equal((await f(`/operacoes/${o.id}/expirar`, await tok(id.ana), { method: 'POST', body: '{}' }))[0], 403); assert.equal((await f('/operacoes/xx/interesse', await tok(id.caio), { method: 'POST', body: '{}' }))[0], 400);
  assert.equal((await f('/verificar/AAAAAAAAAAAAAAAA'))[0], 404); api.close(); api.closeAllConnections();
});
test('integrações externas recusam sem fingir sucesso', async () => {
  for (const f of [() => I.assinatura.solicitar(), () => I.pagamento.cobrar(), () => I.crm.consultar()]) await assert.rejects(f(), erro('integracao_desligada'));
  assert.deepEqual(await I.consultarCnes('1234567', async () => ({ ok: true, json: async () => ({ nome_fantasia: 'UPA' }) })), { cnes: '1234567', nome: 'UPA' }); await assert.rejects(I.consultarCnes('12'));
});
