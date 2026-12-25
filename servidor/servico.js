/* Serviço: carrega o contexto, chama o mesmo motor do site e grava tudo numa única transação. */
import { randomUUID } from 'node:crypto';
import { criar, executar, vistaPara, vistaVerificacao, ErroRegra } from '../site/plantoes/nucleo/operacoes.js';
import { filtrarTexto, FLAGS } from '../site/plantoes/nucleo/regras.js';
import { GENESE, elo, sha256, conferirPdfAssinado } from '../site/plantoes/nucleo/prova.js';
import { gerarPdf } from '../site/plantoes/nucleo/documento.js';
import * as C from '../site/plantoes/nucleo/cadastro.js';
import { FINAIS } from '../site/plantoes/nucleo/estados.js';

const nega = (c, m) => { throw new ErroRegra(c, m); };

export class Servico {
  constructor(pool, { flags = FLAGS, base = 'https://medicaralia.com.br/verificar/', relogio = () => new Date() } = {}) { Object.assign(this, { pool, flags, base, relogio }); }

  /* papel: 'medico' | 'coordenacao' | 'admin' | 'sistema'. O banco confere se a pessoa tem mesmo o papel. */
  async tx(usuario, papel, f) {
    const c = await this.pool.connect();
    try {
      await c.query('begin'); await c.query('set local role plantoes_app');
      await c.query("select set_config('app.usuario', $1, true), set_config('app.papel', $2, true)", [usuario || '', papel]);
      const r = await f(c); await c.query('commit'); return r;
    } catch (e) {
      await c.query('rollback');
      if (e.code === '23P01') nega('conflito', 'Há outro plantão nesse horário.');
      if (e.code === '23505' && e.constraint === 'um_plantao_uma_negociacao') nega('duplicado', 'Este plantão já está em outra negociação.');
      throw e;
    } finally { c.release(); }
  }

  async ator(u) {
    if (u.papel === 'sistema') return { tipo: 'sistema', id: 'relogio', instituicoes: [], mfa: true };
    return this.tx(u.id, u.papel, async (c) => {
      if (u.papel === 'coordenacao') {
        const r = await c.query('select instituicao_id i from coordenadores where usuario_id = eu() and (ate is null or ate > now())');
        if (!r.rowCount) nega('permissao', 'Seu acesso de coordenação ainda não foi conferido.');
        return { tipo: 'coordenacao', id: u.id, instituicoes: r.rows.map((x) => x.i), mfa: !!u.mfa };
      }
      if (u.papel === 'admin') { if (!(await c.query('select sou_admin() s')).rows[0].s) nega('permissao', 'Acesso restrito.'); return { tipo: 'admin', id: u.id, instituicoes: [], mfa: !!u.mfa }; }
      return { tipo: 'medico', id: u.id, instituicoes: [], mfa: !!u.mfa };
    });
  }

  async contexto(c, ator, instId, ids, opId) {
    const [i, m, v, e, a] = await Promise.all([
      c.query('select * from instituicoes where id = $1', [instId]), c.query('select * from medicos where id = any($1)', [ids]),
      c.query('select * from vinculos where instituicao_id = $1 and medico_id = any($2)', [instId, ids]),
      c.query("select * from escala where medico_id = any($1) and fim > now() - interval '3 days'", [ids]),
      c.query('select id, corpo from operacoes where estado <> all($1) and (titular_id = any($2) or substituto_id = any($2)) and id is distinct from $3', [FINAIS, ids, opId]),
    ]);
    const data = (x) => ({ ...x, inicio: x.inicio.toISOString(), fim: x.fim.toISOString() });
    const esc = e.rows.map(data);
    return {
      ator, agora: this.relogio(), flags: this.flags, instituicao: i.rows[0], novoId: randomUUID, demonstracao: false,
      medico: (x) => { const r = m.rows.find((y) => y.id === x); return r && (r.suspenso ? { ...r, crm_situacao: 'suspenso' } : r); },
      vinculo: (x) => v.rows.find((y) => y.medico_id === x) || null, agenda: (x) => esc.filter((y) => y.medico_id === x), ativas: a.rows.map((x) => x.corpo),
    };
  }

  async gravar(c, r) {
    const { op, eventos, efeitos, avisos } = r, ativos = op.interessados.filter((x) => x.ativo).map((x) => x.medico_id);
    await c.query(`insert into operacoes (id, protocolo, codigo, estado, modalidade, instituicao_id, titular_id, substituto_id, interessados, escala_id, contrapartida_id, rev, corpo, fim_previsto)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) on conflict (id) do update set estado = excluded.estado, substituto_id = excluded.substituto_id, interessados = excluded.interessados,
      contrapartida_id = excluded.contrapartida_id, rev = excluded.rev, corpo = excluded.corpo`,
    [op.id, op.protocolo, op.codigo, op.estado, op.modalidade, op.instituicao_id, op.titular_id, op.substituto_id, ativos, op.escala_id, op.contrapartida?.escala_id || null, op.rev, op, op.plantao.inicio || null]);
    const u = (await c.query('select ordem, hash from eventos where operacao_id = $1 order by ordem desc limit 1', [op.id])).rows[0];
    let ant = u?.hash || GENESE, n = u?.ordem || 0;
    for (const e of eventos) { n++; const corpo = { seq: n, ...e }, h = await elo(ant, corpo); await c.query('insert into eventos (operacao_id, ordem, corpo, anterior, hash) values ($1,$2,$3,$4,$5)', [op.id, n, corpo, ant, h]); ant = h; }
    for (const f of efeitos) await this.efeito(c, f);
    for (const a of avisos) await c.query('insert into avisos (para, operacao_id, texto) values ($1,$2,$3)', [a.para, a.operacao_id, a.texto]);
  }

  async efeito(c, f) {
    const um = (r) => { if (r.rowCount !== 1) nega('conflito', 'A escala mudou. Atualize e tente de novo.'); return r.rows[0]; };
    if (f.tipo === 'transferir') um(await c.query('update escala set medico_id = $1, veio_de = $2, origem = $3 where id = $4 and medico_id = $2', [f.para, f.de, f.operacao_id, f.escala_id]));
    if (f.tipo === 'incluir') await c.query('insert into escala (medico_id, instituicao_id, inicio, fim, setor, especialidade, tipo, origem) values ($1,$2,$3,$4,$5,$6,$7,$8)', [f.medico_id, f.instituicao_id, f.plantao.inicio, f.plantao.fim, f.plantao.setor || '', f.plantao.especialidade, f.plantao.tipo, f.operacao_id]);
    if (f.tipo === 'dividir') {
      const x = um(await c.query('delete from escala where id = $1 returning *', [f.escala_id]));
      const põe = (id, m, a, b, extra) => c.query('insert into escala (id, medico_id, instituicao_id, inicio, fim, setor, especialidade, tipo, origem, veio_de, parte_de, base_inicio, base_fim) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)', [id, m, x.instituicao_id, a, b, x.setor, x.especialidade, x.tipo, ...extra]);
      if (new Date(f.inicio) > x.inicio) await põe(x.id, x.medico_id, x.inicio, f.inicio, [x.origem, x.veio_de, x.parte_de, x.base_inicio, x.base_fim]);
      await põe(randomUUID(), f.para, f.inicio, f.fim, [f.operacao_id, x.medico_id, x.id, x.inicio, x.fim]);
      if (new Date(f.fim) < x.fim) await põe(randomUUID(), x.medico_id, f.fim, x.fim, [f.operacao_id, null, x.id, null, null]);
    }
    if (f.tipo === 'desfazer') {
      const daqui = (await c.query('select * from escala where origem = $1 for update', [f.operacao_id])).rows;
      if (!daqui.length) nega('conflito', 'Este plantão já passou por outra operação. Revogue a mais recente primeiro.');
      const parte = daqui.find((y) => y.base_inicio);
      if (parte) {
        const base = (await c.query('select * from escala where id = $1 for update', [parte.parte_de])).rows, todas = [...base, ...daqui];
        if (todas.some((y) => y !== parte && y.medico_id !== parte.veio_de) || todas.reduce((t, y) => t + (y.fim - y.inicio), 0) !== parte.base_fim - parte.base_inicio) nega('conflito', 'Parte deste plantão já passou por outra operação.');
        await c.query('delete from escala where id = any($1)', [todas.map((y) => y.id)]);
        await c.query('insert into escala (id, medico_id, instituicao_id, inicio, fim, setor, especialidade, tipo) values ($1,$2,$3,$4,$5,$6,$7,$8)', [parte.parte_de, parte.veio_de, parte.instituicao_id, parte.base_inicio, parte.base_fim, parte.setor, parte.especialidade, parte.tipo]);
      } else {
        await c.query('delete from escala where origem = $1 and veio_de is null', [f.operacao_id]);
        await c.query('update escala set medico_id = veio_de, veio_de = null, origem = null where origem = $1', [f.operacao_id]);
      }
    }
  }

  aberto() { if (!this.flags.operacoes_reais) nega('fechado', 'O Medicaralia Plantões ainda não está aberto.'); }

  /* chave: identificador do pedido enviado pelo cliente. Repetir o mesmo pedido devolve a mesma resposta. */
  async comando(u, chave, montar) {
    this.aberto();
    if (!/^[\w-]{8,80}$/.test(chave || '')) nega('chave', 'Pedido sem identificador.');
    const ator = await this.ator(u);
    return this.tx(u.id, 'sistema', async (c) => {
      await c.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [u.id + chave]);
      const ja = await c.query('select resposta from pedidos where usuario_id = $1 and chave = $2', [u.id, chave]);
      if (ja.rowCount) return ja.rows[0].resposta;
      const r = await montar(c, ator); await this.gravar(c, r);
      const v = vistaPara(r.op, ator);
      await c.query('insert into pedidos (usuario_id, chave, resposta) values ($1,$2,$3)', [u.id, chave, v ?? {}]);
      return v;
    });
  }
  criar(u, chave, d) {
    return this.comando(u, chave, async (c, ator) => criar(d, await this.contexto(c, ator, d.instituicao_id, [ator.id], null)));
  }
  executar(u, chave, id, acao, d = {}) {
    if (['registrar_pdf', 'expirar'].includes(acao)) nega('permissao', 'Ação do sistema.');
    return this.comando(u, chave, (c, ator) => this.passo(c, ator, id, acao, d));
  }
  async passo(c, ator, id, acao, d) {
    const l = await c.query('select corpo from operacoes where id = $1 for update', [id]);
    if (!l.rowCount || !vistaPara(l.rows[0].corpo, ator)) nega('nao_encontrada', 'Operação não encontrada.');
    const op = l.rows[0].corpo, ids = [...new Set([op.titular_id, op.substituto_id, ator.tipo === 'medico' ? ator.id : null, d.medico_id, ...op.interessados.map((i) => i.medico_id)].filter(Boolean))];
    const ctx = await this.contexto(c, ator, op.instituicao_id, ids, op.id);
    if (acao === 'assinar') d = await this.receberAssinado(c, op, ator, d);
    const r = await executar(op, acao, d, ctx);
    if (acao === 'autorizar') {
      await this.gravar(c, r);
      const pdf = await gerarPdf(r.op, ctx.instituicao, { ...this.pessoas(r.op, ctx), coordenacao: (await c.query('select nome, cargo from coordenadores where usuario_id = $1 and instituicao_id = $2', [ator.id, op.instituicao_id])).rows[0] }, { base: this.base }), h = await sha256(pdf);
      await c.query("insert into arquivos (sha256, operacao_id, papel, bytes) values ($1,$2,'original',$3)", [h, op.id, Buffer.from(pdf)]);
      return executar(r.op, 'registrar_pdf', { pdf_sha256: h }, ctx);
    }
    return r;
  }
  pessoas(op, ctx) { const p = (id) => { const m = id && ctx.medico(id); return m ? { nome: m.nome, crm: m.crm, uf: m.uf_crm } : null; }; return { titular: p(op.titular_id), substituto: p(op.substituto_id) }; }
  /* Cada pessoa assina o arquivo mais recente. O começo tem de ser idêntico ao documento emitido. */
  async receberAssinado(c, op, ator, d) {
    const bytes = Buffer.from(String(d.arquivo_base64 || ''), 'base64');
    if (bytes.length < 100 || bytes.length > 8e6) nega('arquivo', 'Envie o PDF assinado, com até 8 MB.');
    const h = op.documento?.pdf_sha256, o = h && (await c.query("select bytes from arquivos where operacao_id = $1 and sha256 = $2", [op.id, h])).rows[0];
    if (!o) nega('arquivo', 'O documento desta versão não foi encontrado.');
    const evidencia = conferirPdfAssinado(o.bytes, bytes), s = await sha256(bytes);
    if (evidencia.contem_original && evidencia.tem_assinatura) await c.query('insert into arquivos (sha256, operacao_id, papel, bytes) values ($1,$2,$3,$4) on conflict do nothing', [s, op.id, 'assinado', bytes]);
    return { metodo: d.metodo, evidencia, arquivo_sha256: s };
  }

  async oportunidades(u) {
    this.aberto(); const ator = await this.ator(u);
    return this.tx(u.id, 'sistema', async (c) => (await c.query("select corpo from operacoes where estado in ('publicado','em_negociacao') and (fim_previsto is null or fim_previsto > now()) order by fim_previsto nulls last limit 200")).rows.map((x) => vistaPara(x.corpo, ator)).filter(Boolean));
  }
  async minhas(u) {
    const ator = await this.ator(u);
    return this.tx(u.id, u.papel, async (c) => (await c.query('select corpo from operacoes order by criado_em desc limit 300')).rows.map((x) => vistaPara(x.corpo, ator)).filter(Boolean));
  }
  trilha(u, id) { return this.tx(u.id, u.papel, async (c) => (await c.query('select corpo, anterior, hash from eventos where operacao_id = $1 order by ordem', [id])).rows.map((x) => ({ ...x.corpo, anterior: x.anterior, hash: x.hash }))); }
  mensagens(u, id, medico) { return this.tx(u.id, u.papel, async (c) => (await c.query('select id, autor_id, texto, em, editada_em from mensagens where operacao_id = $1 and medico_id = $2 order by em', [id, medico])).rows); }
  async escrever(u, id, medico, texto) {
    this.aberto(); const e = filtrarTexto(texto); if (e) nega('texto', e);
    return this.tx(u.id, u.papel, async (c) => (await c.query('insert into mensagens (operacao_id, medico_id, autor_id, texto) values ($1,$2,eu(),$3) returning id, em', [id, medico, texto.trim()])).rows[0]);
  }
  arquivo(u, id, h) { return this.tx(u.id, u.papel, async (c) => (await c.query('select bytes from arquivos where operacao_id = $1 and sha256 = $2', [id, h])).rows[0]?.bytes || null); }

  verificar(codigo) {
    if (!/^[2-9A-HJ-NP-Z]{16}$/.test(codigo || '')) return null;
    return this.tx('', 'sistema', async (c) => {
      const o = (await c.query('select o.corpo, i.nome, i.regras from operacoes o join instituicoes i on i.id = o.instituicao_id where o.codigo = $1', [codigo])).rows[0]; if (!o) return null;
      const n = (await c.query('select id, nome from medicos where id = any($1)', [[o.corpo.titular_id, o.corpo.substituto_id].filter(Boolean)])).rows;
      return vistaVerificacao(o.corpo, o, (id) => n.find((x) => x.id === id)?.nome || null);
    });
  }
  /* Tudo o que a pessoa pode ver, já recortado pelo banco. */
  async estado(u) {
    const ator = await this.ator(u), oportunidades = this.flags.operacoes_reais ? await this.oportunidades(u) : [], operacoes = await this.minhas(u);
    return this.tx(u.id, u.papel, async (c) => {
      const q = async (s) => (await c.query(s)).rows;
      const r = { medicos: await q('select * from medicos order by nome'), instituicoes: await q('select * from instituicoes order by nome'), vinculos: await q('select * from vinculos'), escala: await q("select * from escala where fim > now() - interval '60 days' order by inicio"),
        avisos: await q('select * from avisos order by id desc limit 100'), disponibilidades: await q('select * from disponibilidades where fim > now() order by inicio'), denuncias: ator.tipo === 'admin' ? await q('select * from mensagens where denunciada') : [] };
      return { eu: { id: u.id, tipo: ator.tipo, instituicoes: ator.instituicoes, medico: r.medicos.find((m) => m.id === u.id) || null }, operacoes, oportunidades, ...r };
    });
  }
  /* Cadastros. A permissão é decidida pelas políticas do banco; aqui só se valida o conteúdo. */
  async cadastro(u, tipo, d) {
    this.aberto(); await this.ator(u);
    const exigeMfa = () => { if (!u.mfa) nega('mfa', 'Confirme o segundo fator de acesso.'); }, prova = () => { if (String(d.evidencia || '').trim().length < 5) nega('cadastro', 'Descreva o que foi conferido.'); return String(d.evidencia).trim(); };
    return this.tx(u.id, u.papel, async (c) => {
      const um = async (s, v) => { const r = await c.query(s, v); if (!r.rowCount) nega('permissao', 'Sem permissão.'); return r; };
      const decide = (t, alvo, dados) => c.query('insert into decisoes_admin (por, tipo, alvo, dados) values (eu(), $1, $2, $3)', [t, alvo, dados]);
      switch (tipo) {
        case 'perfil.salvar': { const p = C.validarPerfil(d); await c.query('insert into medicos (id, nome, crm, uf_crm, especialidades) values (eu(), $1, $2, $3, $4)', [p.nome, p.crm, p.uf_crm, p.especialidades]); return null; }
        case 'vinculo.pedir': await c.query('insert into vinculos (medico_id, instituicao_id, regime) values (eu(), $1, $2)', [d.instituicao_id, C.validarRegime(d.regime)]); return null;
        case 'disponibilidade.salvar': { const p = C.validarPeriodo(d); await c.query('insert into disponibilidades (medico_id, inicio, fim) values (eu(), $1, $2)', [p.inicio, p.fim]); return null; }
        case 'disponibilidade.remover': await um('delete from disponibilidades where id = $1', [d.id]); return null;
        case 'avisos.ler': await c.query('update avisos set lido_em = now() where lido_em is null'); return null;
        case 'mensagem.escrever': return this.escrever(u, d.operacao_id, d.medico_id, d.texto);
        case 'mensagem.editar': { const f = filtrarTexto(d.texto); if (f) nega('texto', f); await um('update mensagens set texto = $2 where id = $1 and autor_id = eu()', [d.id, d.texto.trim()]); return null; }
        case 'mensagem.denunciar': await um('update mensagens set denunciada = true where id = $1', [d.id]); return null;
        case 'vinculo.habilitar': { exigeMfa(); const m = (await um('select crm_situacao, suspenso from medicos where id = $1', [d.medico_id])).rows[0]; if (d.habilitado && (m.crm_situacao !== 'ativo' || m.suspenso)) nega('crm', 'O CRM ainda não foi conferido.');
          await um('update vinculos set habilitado = $3, habilitado_por = eu() where medico_id = $1 and instituicao_id = $2 and coordeno(instituicao_id)', [d.medico_id, d.instituicao_id, !!d.habilitado]); return null; }
        case 'regras.salvar': exigeMfa(); await um('update instituicoes set regras = $2 where id = $1', [d.instituicao_id, C.validarRegras(d.regras || {})]); return null;
        case 'escala.importar': {
          exigeMfa(); const h = (await c.query('select m.* from medicos m join vinculos v on v.medico_id = m.id where v.instituicao_id = $1 and v.habilitado and coordeno(v.instituicao_id)', [d.instituicao_id])).rows, r = C.lerPlanilha(d.csv, h, (await c.query('select * from escala where instituicao_id = $1', [d.instituicao_id])).rows);
          if (!r.problemas.length && !d.conferir) for (const x of r.boas) await c.query('insert into escala (medico_id, instituicao_id, inicio, fim, setor, especialidade) values ($1,$2,$3,$4,$5,$6)', [x.medico_id, d.instituicao_id, x.inicio, x.fim, x.setor, x.especialidade]);
          return r;
        }
        case 'medico.conferir': { exigeMfa(); if (!C.VERIFICACOES[d.chave]) nega('cadastro', 'Item desconhecido.'); const e = prova();
          await um("update medicos set verificacoes = verificacoes || jsonb_build_object($2::text, jsonb_build_object('em', now(), 'validade', now() + interval '180 days')), crm_situacao = case when $2 = 'crm' then 'ativo' else crm_situacao end where id = $1", [d.medico_id, d.chave]); await decide('medico.' + d.chave, d.medico_id, { evidencia: e }); return null; }
        case 'medico.suspender': exigeMfa(); await um('update medicos set suspenso = $2 where id = $1', [d.medico_id, !!d.suspenso]); await decide('medico.suspenso', d.medico_id, { suspenso: !!d.suspenso }); return null;
        case 'instituicao.conferir': exigeMfa(); await c.query('select conferir_instituicao($1, $2, $3)', [d.instituicao_id, !!d.participante, prova()]); return null;
        default: nega('acao', 'Ação desconhecida.');
      }
    });
  }
  /* Rodar a cada minuto. Sem decisão até o início, a operação expira; silêncio nunca autoriza. */
  async expirar() {
    const ator = await this.ator({ papel: 'sistema' }); let n = 0;
    const ids = await this.tx('', 'sistema', async (c) => (await c.query("select id from operacoes where estado in ('publicado','em_negociacao','em_analise','autorizado','assinando') and fim_previsto <= $1", [this.relogio()])).rows);
    for (const { id } of ids) try { await this.tx('', 'sistema', async (c) => this.gravar(c, await this.passo(c, ator, id, 'expirar', {}))); n++; } catch (e) { if (!e.codigo) throw e; }
    return n;
  }
}
