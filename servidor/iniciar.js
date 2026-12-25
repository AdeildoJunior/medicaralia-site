/* node iniciar.js — precisa de DATABASE_URL, AUTH_JWKS, AUTH_EMISSOR e AUTH_PUBLICO no ambiente.
   OPERACOES_REAIS=sim só depois da lista em docs/plantoes/abertura.md. */
import pg from 'pg';
import { Servico } from './servico.js';
import { criarApi, autenticador } from './api.js';
import { FLAGS } from '../site/plantoes/nucleo/regras.js';
const { DATABASE_URL, AUTH_JWKS, AUTH_EMISSOR, AUTH_PUBLICO, OPERACOES_REAIS, PORT = 8080 } = process.env;
if (!DATABASE_URL || !AUTH_JWKS || !AUTH_EMISSOR || !AUTH_PUBLICO) { console.error('Faltam variáveis de ambiente.'); process.exit(1); }
const s = new Servico(new pg.Pool({ connectionString: DATABASE_URL }), { flags: { ...FLAGS, operacoes_reais: OPERACOES_REAIS === 'sim' } });
setInterval(() => s.expirar().catch((e) => console.error('expirar', e.code || e.name)), 60000);
criarApi(s, autenticador({ jwks: AUTH_JWKS, emissor: AUTH_EMISSOR, publico: AUTH_PUBLICO })).listen(PORT);
