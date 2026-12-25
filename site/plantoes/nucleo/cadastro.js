/* Validações de cadastro, regras da instituição e planilha de escala. Usadas pelo site e pelo servidor. */
import { REGIMES, MODALIDADES, REGRAS_PADRAO, sobrepoe } from './regras.js';

export const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
export const ESPECIALIDADES = ['Anestesiologia', 'Cardiologia', 'Cirurgia geral', 'Clínica médica', 'Emergência', 'Ginecologia e obstetrícia', 'Medicina intensiva', 'Neurologia', 'Ortopedia', 'Pediatria', 'Psiquiatria', 'Radiologia'];
export const TIPOS_INSTITUICAO = ['Hospital privado', 'Hospital público', 'Hospital universitário', 'Hospital militar', 'Hospital filantrópico', 'UPA', 'Pronto atendimento', 'Clínica', 'Organização social', 'Cooperativa', 'Empresa de gestão médica'];
export const VERIFICACOES = { identidade: 'Identidade', crm: 'CRM', especialidade: 'Especialidade (RQE)', documentacao: 'Documentação' };
const erro = (m) => { const e = new Error(m); e.codigo = 'cadastro'; throw e; };

export function validarPerfil(d) {
  const nome = String(d.nome || '').trim().replace(/\s+/g, ' '), crm = String(d.crm || '').replace(/\D/g, '');
  if (nome.split(' ').length < 2) erro('Escreva seu nome completo.');
  if (!/^\d{2,7}$/.test(crm)) erro('Confira o número do CRM.');
  if (!UFS.includes(d.uf_crm)) erro('Escolha o estado do CRM.');
  const esp = (d.especialidades || []).filter((x) => ESPECIALIDADES.includes(x));
  return { nome, crm, uf_crm: d.uf_crm, especialidades: esp };
}
export function validarRegras(r) {
  const n = (v, a, b, p) => { const x = Number(v); return Number.isFinite(x) && x >= a && x <= b ? x : p; }, P = REGRAS_PADRAO;
  return {
    modalidades: (r.modalidades || []).filter((m) => MODALIDADES[m]), base_normativa: String(r.base_normativa || '').trim().slice(0, 300),
    mesma_equipe: r.mesma_equipe !== false, mesma_especialidade: r.mesma_especialidade !== false,
    antecedencia_horas: n(r.antecedencia_horas, 0, 720, P.antecedencia_horas), max_horas_seguidas: n(r.max_horas_seguidas, 6, 36, P.max_horas_seguidas), descanso_minimo_horas: n(r.descanso_minimo_horas, 0, 48, P.descanso_minimo_horas),
    assinatura_minima: r.assinatura_minima === 'qualificada' ? 'qualificada' : 'avancada', coordenacao_assina: r.coordenacao_assina !== false,
  };
}
export const validarRegime = (r) => (REGIMES[r] ? r : erro('Escolha o tipo de vínculo.'));
export function validarPeriodo(d) {
  const a = new Date(d.inicio), b = new Date(d.fim);
  if (isNaN(a) || isNaN(b) || b <= a) erro('Confira a data e os horários.'); if (b - a > 86400000) erro('Use no máximo 24 horas por período.');
  return { inicio: a.toISOString(), fim: b.toISOString() };
}
/* Brasil sem horário de verão. O fuso padrão é o de Brasília; "fim" menor que "início" vira o dia seguinte. */
export function periodoLocal(data, ini, fim, fuso = '-03:00') {
  const a = new Date(`${data}T${ini}:00${fuso}`), b = new Date(`${data}T${fim}:00${fuso}`); if (isNaN(a) || isNaN(b)) erro('Confira a data e os horários.');
  if (b <= a) b.setTime(+b + 86400000); return { inicio: a.toISOString(), fim: b.toISOString() };
}
const COLUNAS = ['crm', 'uf', 'data', 'inicio', 'fim', 'setor', 'especialidade'];
/* Planilha CSV: crm;uf;data;inicio;fim;setor;especialidade. Mostra cada linha com problema; só grava se todas estiverem certas. */
export function lerPlanilha(csv, medicos, escala) {
  const linhas = String(csv || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim()), sep = (linhas[0] || '').includes(';') ? ';' : ',';
  const cab = (linhas.shift() || '').split(sep).map((c) => c.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')), falta = COLUNAS.filter((c) => !cab.includes(c));
  if (falta.length) erro('Faltam colunas: ' + falta.join(', ') + '.'); if (!linhas.length) erro('A planilha está vazia.'); if (linhas.length > 2000) erro('Use até 2.000 linhas por vez.');
  const boas = [], problemas = [];
  linhas.forEach((l, i) => {
    const c = l.split(sep).map((x) => x.trim().replace(/^"|"$/g, '')), v = Object.fromEntries(cab.map((k, j) => [k, c[j] || ''])), n = i + 2;
    const m = medicos.find((x) => x.crm === v.crm && x.uf_crm === v.uf.toUpperCase()); if (!m) return problemas.push(`Linha ${n}: médico não habilitado nesta instituição.`);
    const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v.data); let p; try { p = periodoLocal(d ? `${d[3]}-${d[2]}-${d[1]}` : v.data, v.inicio.padStart(5, '0'), v.fim.padStart(5, '0')); } catch { return problemas.push(`Linha ${n}: data ou horário inválido.`); }
    const esp = ESPECIALIDADES.find((x) => x.toLowerCase() === v.especialidade.toLowerCase()); if (!esp) return problemas.push(`Linha ${n}: especialidade desconhecida.`);
    const novo = { medico_id: m.id, ...p, setor: v.setor.slice(0, 60), especialidade: esp, tipo: 'presencial' };
    if ([...escala, ...boas].some((x) => x.medico_id === m.id && sobrepoe(x, novo))) return problemas.push(`Linha ${n}: ${m.nome} já tem plantão nesse horário.`);
    boas.push(novo);
  });
  return { boas, problemas };
}
/* Célula que começa com =, +, - ou @ vira texto, para a planilha não executar fórmula. */
export const csv = (linhas) => '\uFEFF' + linhas.map((l) => l.map((c) => { let t = String(c ?? ''); if (/^[=+\-@\t]/.test(t)) t = "'" + t; return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }).join(';')).join('\r\n');
