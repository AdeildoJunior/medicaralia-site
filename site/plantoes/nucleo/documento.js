/* Documento da substituição em PDF, gerado sem biblioteca. Mesmo conteúdo, mesmos bytes, mesmo hash. */
import { MODALIDADES, REGIMES } from './regras.js';
import { termosDe } from './operacoes.js';
import { canonico, sha256 } from './prova.js';
import { matriz } from './qr.js';

const F = { timeZone: 'America/Sao_Paulo' };
export const dataLonga = (d) => new Date(d).toLocaleDateString('pt-BR', { ...F, day: '2-digit', month: '2-digit', year: 'numeric' });
export const hora = (d) => new Date(d).toLocaleTimeString('pt-BR', { ...F, hour: '2-digit', minute: '2-digit' });
export const periodo = (p) => (p?.inicio ? `${dataLonga(p.inicio)}, das ${hora(p.inicio)} às ${hora(p.fim)}` : 'A combinar');
export const reais = (c) => 'R$ ' + (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/* Larguras aproximadas da Helvetica (por mil), para quebrar as linhas. */
const L = {}; 'iljI.,:;|!\'()[]/ '.split('').forEach((c) => { L[c] = 290; }); 'mwMW'.split('').forEach((c) => { L[c] = 840; }); 'ABCDEFGHKNOPQRSUVXYZ&'.split('').forEach((c) => { L[c] = 710; });
const larg = (t, c) => Array.from(t).reduce((a, x) => a + (L[x] || 565), 0) * c / 1000;
const win = (t) => Array.from(t.replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/’/g, "'")).map((c) => { const n = c.charCodeAt(0); return n < 256 ? n : 63; });
const hex = (t) => '<' + win(t).map((n) => n.toString(16).padStart(2, '0')).join('') + '>';

/* pessoas: { titular, substituto, coordenacao } com { nome, crm, uf } */
export async function gerarPdf(op, instituicao, pessoas, { base, demonstracao = false }) {
  const mod = MODALIDADES[op.modalidade], paginas = [[]]; let y = 790;
  const cor = (h) => `${[0, 2, 4].map((i) => (parseInt(h.substr(i, 2), 16) / 255).toFixed(3)).join(' ')} rg`;
  const add = (x) => paginas[paginas.length - 1].push(x);
  const linha = (t, c = 10.5, f = 'F1', x = 56, k = '30360c') => { if (y < 70) { paginas.push([]); y = 790; } add(`BT ${cor(k)} /${f} ${c} Tf ${x} ${y.toFixed(1)} Td ${hex(t)} Tj ET`); };
  const texto = (t, c = 10.5, f = 'F1', x = 56, w = 483, k) => { let l = ''; const sai = () => { linha(l, c, f, x, k); y -= c * 1.45; l = ''; }; t.split(' ').forEach((p) => { const n = l ? l + ' ' + p : p; if (l && larg(n, c) > w) { sai(); l = p; } else l = n; }); if (l) sai(); };
  const titulo = (t) => { y -= 10; linha(t, 12.5, 'F2'); y -= 19; };
  const par = (a, b) => { linha(a, 10, 'F1', 56, '5b5f3f'); texto(b, 10.5, 'F1', 190, 349); };
  const pes = (p) => (p ? `${p.nome}, CRM-${p.uf} ${p.crm}` : 'A designar');

  linha('Medicar', 20, 'F2', 56, '39420f'); linha('alia', 20, 'F2', 131.6, '768418'); y -= 34;
  texto(op.titular_id ? 'Termo de substituição de plantão' : 'Termo de cobertura de plantão', 18, 'F2'); y -= 2;
  texto(`Protocolo ${op.protocolo}. Versão ${op.versao}.`, 10.5, 'F1', 56, 483, '5b5f3f');
  if (demonstracao) { y -= 4; texto('DEMONSTRAÇÃO. Pessoas e instituição fictícias. Documento sem valor jurídico.', 10.5, 'F2', 56, 483, '9a3412'); }
  titulo('Partes');
  if (op.titular_id) { par('Titular', pes(pessoas.titular)); par('Vínculo do titular', REGIMES[op.titular_regime] || '-'); }
  par('Quem assume', pes(pessoas.substituto)); par('Instituição', `${instituicao.nome}${instituicao.cnes ? `, CNES ${instituicao.cnes}` : ''}`);
  titulo('Plantão');
  par('Modalidade', mod.nome); par('Período', periodo(op.plantao));
  if (op.plantao.vezes > 1) par('Repetição', `${op.plantao.repete}, ${op.plantao.vezes} vezes`);
  par('Especialidade', op.plantao.especialidade); if (op.plantao.setor) par('Setor', op.plantao.setor);
  if (op.contrapartida) par('Dado em troca', `${periodo(op.contrapartida)}${op.contrapartida.setor ? ', ' + op.contrapartida.setor : ''}`);
  if (op.valor_centavos) par('Remuneração', `${reais(op.valor_centavos)}, paga ${op.pagador === 'instituicao' ? 'pela instituição' : 'pelo titular'} fora da plataforma`);
  titulo('Autorização da instituição');
  par('Decisão', `Autorizado em ${dataLonga(op.autorizacao.em)}, às ${hora(op.autorizacao.em)}`);
  if (pessoas.coordenacao) par('Responsável', pessoas.coordenacao.nome + (pessoas.coordenacao.cargo ? ', ' + pessoas.coordenacao.cargo : ''));
  if (op.autorizacao.base) par('Norma ou contrato', op.autorizacao.base);
  if (op.autorizacao.justificativa) par('Justificativa', op.autorizacao.justificativa);
  titulo('Condições');
  [
    'Este termo só produz efeito depois da assinatura de todos os indicados e da formalização no sistema. Até lá, a escala não muda.',
    'Quem assume o plantão responde pelos atos que praticar e registra a própria presença. O titular substituído não assina nem registra o plantão realizado por outro médico.',
    'A passagem de plantão é feita de médico para médico.',
    'Mudança de data, pessoa ou valor gera nova versão, nova autorização e novas assinaturas.',
    'As partes aceitam a assinatura eletrônica como meio de prova deste termo (MP 2.200-2/2001, art. 10, § 2º).',
    'A Medicaralia registra a operação. Não emprega médicos, não intermedeia o pagamento e não garante a realização do plantão.',
  ].forEach((t, i) => { linha(`${i + 1}.`); texto(t, 10.5, 'F1', 74, 465); y -= 3; });
  titulo('Conferência');
  if (y < 180) { paginas.push([]); y = 790; }
  const termos = await sha256(canonico(termosDe(op, instituicao))), url = `${base}#/${op.codigo}`, q = matriz(url), t = 96 / q.length;
  add(cor('30360c')); q.forEach((l, r) => l.forEach((x, c) => { if (x) add(`${(56 + c * t).toFixed(2)} ${(y - 4 - (r + 1) * t + 12).toFixed(2)} ${(t + .05).toFixed(2)} ${(t + .05).toFixed(2)} re f`); }));
  const topo = y; [['Código', op.codigo], ['Endereço', base], ['SHA-256 dos termos', termos.slice(0, 32)], ['', termos.slice(32)]].forEach(([a, b]) => { if (a) linha(a, 9.5, 'F1', 172, '5b5f3f'); linha(b, 9.5, 'F1', 272); y -= 15; });
  y -= 4; texto('O código e o hash mostram que os termos não mudaram. A validade de cada assinatura é conferida no validador do ITI, em validar.iti.gov.br.', 9.5, 'F1', 172, 367, '5b5f3f');
  y = Math.min(y, topo - 100);

  const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0)), objs = [], n = paginas.length;
  objs.push('<</Type/Catalog/Pages 2 0 R/Lang(pt-BR)>>', `<</Type/Pages/Count ${n}/Kids[${paginas.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
  paginas.forEach((p, i) => {
    y = 40; const pe = `BT ${cor('5b5f3f')} /F1 9 Tf 56 40 Td ${hex(`${op.protocolo} · página ${i + 1} de ${n}`)} Tj ET`, s = p.concat(pe).join('\n');
    objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${6 + i * 2} 0 R/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>>>`, `<</Length ${s.length}>>\nstream\n${s}\nendstream`);
  });
  let pdf = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'; const pos = [];
  objs.forEach((o, i) => { pos.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = pdf.length, id = (await sha256(termos + op.codigo)).slice(0, 32);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${pos.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${objs.length + 1}/Root 1 0 R/ID[<${id}><${id}>]>>\nstartxref\n${x}\n%%EOF\n`;
  return enc(pdf);
}
