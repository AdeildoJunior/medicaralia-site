import { ESTADOS } from '../plantoes/nucleo/estados.js';
import { sha256, conferirPdfAssinado } from '../plantoes/nucleo/prova.js';
import { periodo, dataLonga, hora } from '../plantoes/nucleo/documento.js';
const DEMO = new URLSearchParams(location.search).get('demo') === '1', res = document.getElementById('res'), form = document.getElementById('busca');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PP = { titular: 'Titular', substituto: 'Quem assume', coordenacao: 'Coordenação' };
let demo = null;
const aviso = (t, p, b = '') => { res.innerHTML = `<section class="vf-res"><h2>${t}</h2><p style="margin:0">${p}</p>${b}</section>`; };
const botao = '<p style="margin:20px 0 0"><a class="mk-btn mk-btn-ghost" href="./?demo=1">Ver um exemplo fictício</a></p>';
async function buscar(c) {
  if (DEMO) { if (!demo) { const { Demo } = await import('../plantoes/nucleo/demo.js'); demo = await new Demo().abrir(); } return demo.verificar(c); }
  const cfg = await fetch('../plantoes/config.json', { cache: 'no-cache' }).then((r) => r.json()); if (!cfg.api) return 'fechado';
  const r = await fetch(`${cfg.api}/verificar/${c}`, { cache: 'no-store', referrerPolicy: 'no-referrer' }); if (r.status === 404) return null; if (!r.ok) throw new Error('falha'); return r.json();
}
async function ver() {
  let c = decodeURIComponent(location.hash.replace(/^#\/?/, '')).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!c && DEMO) { await buscar('X'); c = demo.exemplo() || ''; }
  if (!c) { res.innerHTML = ''; return; }
  form.c.value = c; if (!/^[2-9A-HJ-NP-Z]{16}$/.test(c)) return aviso('Confira o código', 'Ele tem 16 letras e números. Não usa 0, 1, I nem O.');
  let v; try { v = await buscar(c); } catch { return aviso('Não foi possível verificar agora', 'Tente de novo em alguns minutos.'); }
  if (v === 'fechado') return aviso('Ainda não há documentos emitidos', 'O Medicaralia Plantões está em preparação. Nenhum termo real foi emitido até agora.', botao);
  if (!v) return aviso('Código não encontrado', DEMO ? 'Documentos da demonstração só existem no navegador em que foram criados.' : 'Confira se digitou todos os caracteres. Se continuar assim, não aceite o documento.');
  const nivel = { avancada: 'gov.br', qualificada: 'ICP-Brasil', demonstracao: 'demonstração, sem valor jurídico' }, quando = (d) => `${dataLonga(d)}, às ${hora(d)}`;
  res.innerHTML = `<section class="vf-res ${v.valido ? '' : 'nao'}"><h2>${v.valido ? 'Termo formalizado' : ['revogado', 'cancelado', 'rejeitado', 'expirado'].includes(v.situacao) ? 'Este termo não vale mais' : 'Este termo ainda não vale'}</h2><p>${DEMO ? 'Exemplo fictício, sem valor jurídico. ' : ''}Protocolo ${esc(v.protocolo)}, versão ${v.versao}.</p>
  <dl><dt>Documento</dt><dd>Emitido pela Medicaralia em ${quando(v.emitido_em)}</dd><dt>Plantão</dt><dd>${esc(v.modalidade)} em ${esc(v.instituicao)}<br>${esc(v.plantao.especialidade)}, ${periodo(v.plantao)}</dd><dt>Autorização da instituição</dt><dd>${v.autorizacao ? `Registrada em ${quando(v.autorizacao.em)}` : 'Não há autorização registrada'}</dd><dt>Assinaturas</dt><dd>${v.assinaturas.map((a) => `${PP[a.papel]}${a.nome ? `, ${esc(a.nome)}` : ''}: ${{ pendente: 'falta assinar', recebida: 'recebida, em conferência', conferida: 'conferida' }[a.estado]}${a.nivel ? ` (${nivel[a.nivel]})` : ''}`).join('<br>')}</dd><dt>Situação</dt><dd>${ESTADOS[v.situacao]}</dd><dt>Integridade</dt><dd>SHA-256 dos termos<br><code>${v.integridade.termos_sha256}</code></dd></dl>
  <div class="vf-arq"><label>Comparar com o seu PDF<input type="file" id="arq" accept="application/pdf"></label><p id="arq-r" role="status"></p></div>
  <p style="margin:24px 0 0;font-size:15px">O hash prova que o conteúdo não mudou. Ele não prova quem assinou. Para conferir as assinaturas, use <a href="https://validar.iti.gov.br" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">validar.iti.gov.br</a>. O arquivo que você escolher não sai do seu aparelho.</p></section>`;
  document.getElementById('arq').onchange = async (e) => { const b = new Uint8Array(await e.target.files[0].arrayBuffer()), h = v.integridade.pdf_sha256, r = document.getElementById('arq-r'); if (await sha256(b) === h) { r.textContent = 'É o documento original, sem assinatura no arquivo.'; return; }
    /* Arquivo assinado: o original é o começo do arquivo, até um dos marcadores de fim. */
    const t = new TextDecoder('latin1').decode(b); let i = -1, ok = false; while (!ok && (i = t.indexOf('%%EOF', i + 1)) > -1) for (const n of [5, 6, 7]) if (await sha256(b.slice(0, i + n)) === h) { ok = conferirPdfAssinado(b.slice(0, i + n), b).tem_assinatura; break; }
    r.textContent = ok ? 'O conteúdo é o do documento original, com assinatura no arquivo.' : 'Este arquivo é diferente do documento emitido.'; };
}
form.addEventListener('submit', (e) => { e.preventDefault(); const h = '#/' + form.c.value.trim().toUpperCase(); if (location.hash === h) ver(); else location.hash = h; });
addEventListener('hashchange', ver); ver();
