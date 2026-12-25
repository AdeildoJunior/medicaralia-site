/* Mesma interface da demonstração, falando com o servidor. Só é usado quando config.json tem o endereço da API. */
export class Remoto {
  constructor(base, papel, token) { Object.assign(this, { base: base.replace(/\/$/, ''), papel, token, cache: null }); }
  async pedir(c, corpo) {
    const r = await fetch(this.base + c, { method: corpo ? 'POST' : 'GET', cache: 'no-store', headers: { authorization: 'Bearer ' + this.token(), 'x-papel': this.papel, ...(corpo && { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }) }, body: corpo && JSON.stringify(corpo) });
    const j = await r.json(); if (!r.ok) { const e = new Error(j.erro); e.codigo = j.codigo || r.status; e.itens = j.itens || []; throw e; } return j;
  }
  async abrir() { this.cache = await this.pedir('/estado'); return this; }
  estado() { return this.cache; }
  async muda(p) { const r = await p; await this.abrir(); return r; }
  criar(d) { return this.muda(this.pedir('/operacoes', d)); }
  executar(id, acao, d) { return this.muda(this.pedir(`/operacoes/${id}/${acao}`, d || {})); }
  comando(tipo, d) { return this.muda(this.pedir('/cadastro/' + tipo, d || {})); }
  trilha(id) { return this.pedir(`/operacoes/${id}/trilha`); }
  mensagens(id, m) { return this.pedir(`/operacoes/${id}/mensagens/${m}`); }
  async pdf(id) { const o = this.cache.operacoes.find((x) => x.id === id), u = o.assinaturas.filter((a) => a.arquivo_sha256 && a.estado !== 'recusada').at(-1); const j = await this.pedir(`/operacoes/${id}/arquivo/${u ? u.arquivo_sha256 : o.documento.pdf_sha256}`); return Uint8Array.from(atob(j.base64), (c) => c.charCodeAt(0)); }
}
