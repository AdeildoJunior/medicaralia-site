/* HTTP. Login por token do provedor de identidade (OIDC). Segundo fator vem no próprio token (aal2). */
import http from 'node:http';
import { createRemoteJWKSet, jwtVerify } from 'jose';

export function autenticador({ jwks, emissor, publico, chaves = createRemoteJWKSet(new URL(jwks)) }) {
  return async (req) => {
    const t = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1]; if (!t) return null;
    try { const { payload: p } = await jwtVerify(t, chaves, { issuer: emissor, audience: publico }); return { id: p.sub, mfa: p.aal === 'aal2' }; } catch { return null; }
  };
}
const STATUS = { nao_encontrada: 404, conflito: 409, duplicado: 409, permissao: 403, mfa: 403, fechado: 503, integracao_desligada: 503 };

export function criarApi(servico, autenticar, { origem = 'https://medicaralia.com.br', limite = 120 } = {}) {
  const uso = new Map();
  return http.createServer(async (req, res) => {
    const manda = (s, x) => { res.writeHead(s, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': origem, vary: 'origin', 'access-control-allow-headers': 'authorization, content-type, idempotency-key, x-papel', 'access-control-allow-methods': 'GET, POST' }); res.end(x === undefined ? '' : JSON.stringify(x)); };
    try {
      if (req.method === 'OPTIONS') return manda(204);
      const ip = req.socket.remoteAddress, min = Math.floor(Date.now() / 60000); if (uso.size > 10000 || uso.get('min') !== min) { uso.clear(); uso.set('min', min); }
      uso.set(ip, (uso.get(ip) || 0) + 1); if (uso.get(ip) > limite) return manda(429, { erro: 'Muitos pedidos. Espere um minuto.' });
      const [, a, b, c, d] = new URL(req.url, 'http://x').pathname.split('/');
      if (a === 'verificar' && req.method === 'GET') { const v = await servico.verificar(b); return v ? manda(200, v) : manda(404, { erro: 'Código não encontrado.' }); }
      const quem = await autenticar(req); if (!quem) return manda(401, { erro: 'Entre na sua conta.' });
      const papel = req.headers['x-papel'] || 'medico'; if (!['medico', 'coordenacao', 'admin'].includes(papel)) return manda(400, { erro: 'Papel desconhecido.' });
      const u = { ...quem, papel }, chave = req.headers['idempotency-key'];
      if (req.method === 'GET') {
        if (a === 'estado') return manda(200, await servico.estado(u));
        if (a === 'operacoes' && c === 'arquivo' && d) { const x = /^[0-9a-f]{64}$/.test(d) && await servico.arquivo(u, b, d); return x ? manda(200, { base64: x.toString('base64') }) : manda(404, { erro: 'Arquivo não encontrado.' }); }
        if (a === 'oportunidades') return manda(200, await servico.oportunidades(u));
        if (a === 'operacoes' && !b) return manda(200, await servico.minhas(u));
        if (a === 'operacoes' && c === 'trilha') return manda(200, await servico.trilha(u, b));
        if (a === 'operacoes' && c === 'mensagens' && d) return manda(200, await servico.mensagens(u, b, d));
      }
      if (req.method === 'POST') {
        let s = ''; for await (const p of req) { s += p; if (s.length > 11e6) return manda(413, { erro: 'Arquivo grande demais.' }); }
        const corpo = s ? JSON.parse(s) : {};
        if (a === 'cadastro' && b) return manda(200, await servico.cadastro(u, b, corpo) ?? {});
        if (a === 'operacoes' && !b) return manda(201, await servico.criar(u, chave, corpo));
        if (a === 'operacoes' && c === 'mensagens' && d) return manda(201, await servico.escrever(u, b, d, corpo.texto));
        if (a === 'operacoes' && c) return manda(200, await servico.executar(u, chave, b, c, corpo));
      }
      manda(404, { erro: 'Endereço não encontrado.' });
    } catch (e) {
      if (e.codigo) return manda(STATUS[e.codigo] || 422, { erro: e.message, codigo: e.codigo, itens: e.itens });
      if (e instanceof SyntaxError || e.code === '22P02') return manda(400, { erro: 'Pedido inválido.' });
      if (e.code === '23505') return manda(409, { erro: 'Este cadastro já existe.' });
      if (e.code === '42501') return manda(403, { erro: 'Sem permissão.' });
      console.error(e.code || e.name); manda(500, { erro: 'Algo deu errado. Tente de novo.' });
    }
  });
}
