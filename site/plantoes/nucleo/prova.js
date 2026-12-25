/* Integridade: texto canônico, SHA-256, protocolo e trilha encadeada.
   O hash mostra que nada mudou. Ele não identifica quem assinou nem torna o acordo legal. */
export function canonico(v) {
  if (Array.isArray(v)) return '[' + v.map(canonico).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonico(v[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
}
export async function sha256(dado) {
  const bytes = typeof dado === 'string' ? new TextEncoder().encode(dado) : dado;
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
const ALFABETO = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; /* 32 símbolos, sem 0, 1, I e O */
export function codigo(n) {
  return Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ALFABETO[b & 31]).join('');
}
/* Protocolo sem sequência: não revela quantas operações existem nem pode ser adivinhado em série. */
export const novoProtocolo = (uf, ano) => `MDP-${ano}-${uf}-${codigo(6)}`;

export const GENESE = '0'.repeat(64);
export async function elo(anterior, evento) {
  return sha256(anterior + canonico(evento));
}
export async function conferirTrilha(eventos) {
  let ant = GENESE;
  for (const e of eventos) {
    const { hash, anterior, ...corpo } = e;
    if (anterior !== ant || await elo(ant, corpo) !== hash) return { integra: false, em: e.seq };
    ant = hash;
  }
  return { integra: true, total: eventos.length };
}

/* Um PDF assinado (gov.br ou ICP-Brasil) acrescenta a assinatura ao fim do arquivo original.
   Conferimos se o começo é idêntico ao documento emitido e se há estrutura de assinatura.
   A validade do certificado continua sendo conferida no validador oficial do ITI. */
export function conferirPdfAssinado(original, assinado) {
  const contem = assinado.length > original.length && original.every((b, i) => assinado[i] === b);
  const fim = new TextDecoder('latin1').decode(assinado.subarray(contem ? original.length : 0));
  return { contem_original: contem, tem_assinatura: /\/ByteRange\s*\[/.test(fim) && /\/Contents\s*</.test(fim) };
}
