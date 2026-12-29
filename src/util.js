// ---------- HTML com escape automático ----------
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const parte = (v) => {
  if (v === null || v === undefined || v === false || v === true) return '';
  if (Array.isArray(v)) return v.map(parte).join('');
  return v instanceof Html ? v.s : String(v).replace(/[&<>"']/g, (c) => ESC[c]);
};
/** Tudo o que entra em ${} é escapado, exceto trechos criados pelo próprio html``. */
export const html = (t, ...v) => new Html(t.reduce((a, s, i) => a + parte(v[i - 1]) + s));

// ---------- Datas (horário de Brasília) ----------
const FUSO = 'America/Sao_Paulo';
export const agora = () => new Date().toISOString();
export const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: FUSO });
export const somarDias = (dia, n) => {
  const d = new Date(dia + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const somarMeses = (mes, n) => {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
};
/** Dia 31 vira o último dia nos meses mais curtos. */
export const diaNoMes = (mes, dia) => {
  const ultimo = somarDias(somarMeses(mes, 1) + '-01', -1), alvo = `${mes}-${String(dia).padStart(2, '0')}`;
  return alvo > ultimo ? ultimo : alvo;
};
export const dataBR = (d) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
export const dataHoraBR = (iso) => new Date(iso).toLocaleString('pt-BR',
  { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const dataValida = (d) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const x = new Date(d + 'T12:00:00Z');
  return !isNaN(x) && x.toISOString().slice(0, 10) === d;
};
export const mesValido = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? '');
export const nomeMes = (m, estilo = 'long') => new Date(m + '-15T12:00:00Z')
  .toLocaleDateString('pt-BR', { month: estilo, year: estilo === 'long' ? 'numeric' : undefined, timeZone: 'UTC' })
  .replace('.', '');

// ---------- Dinheiro (centavos) ----------
export const reais = (c) => ((c ?? 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const paraCampo = (c) => (c == null ? '' : (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }));
/** Aceita "1.234,56", "1234,56", "1234.56", "1.234" e "R$ 50". Devolve centavos, ou null se inválido. */
export function centavos(texto) {
  let t = String(texto ?? '').replace(/R\$|\s/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '');
  t = t.replace(',', '.');
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

// ---------- Leitura de formulários ----------
export class ErroDeFormulario extends Error {}

/** campos: { nome: { rotulo, tipo, obrigatorio, opcoes, max } } */
export function lerFormulario(corpo, campos) {
  const saida = {};
  for (const [nome, c] of Object.entries(campos)) {
    const bruto = corpo?.[nome];
    const v = (typeof bruto === 'string' ? bruto : '').trim();
    const falha = (m) => { throw new ErroDeFormulario(`${c.rotulo}: ${m}`); };
    if (!v) {
      if (c.obrigatorio) falha('preencha este campo.');
      saida[nome] = null; continue;
    }
    if (v.length > (c.max ?? (c.tipo === 'textarea' ? 2000 : 200))) falha('texto longo demais.');
    if (c.tipo === 'dinheiro') {
      saida[nome] = centavos(v);
      if (saida[nome] === null) falha('valor inválido. Use o formato 1.234,56.');
      if (c.positivo && saida[nome] === 0) falha('o valor precisa ser maior que zero.');
    } else if (c.tipo === 'numero') {
      const n = v.replace(/\./g, '');
      if (!/^\d{1,9}$/.test(n)) falha('use apenas números inteiros.');
      saida[nome] = Number(n);
    } else if (c.tipo === 'date') {
      if (!dataValida(v)) falha('data inválida.');
      saida[nome] = v;
    } else if (c.tipo === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) falha('e-mail inválido.');
      saida[nome] = v;
    } else if (c.tipo === 'select') {
      const o = c.opcoes.find(([valor]) => String(valor) === v);
      if (!o) falha('opção inválida.');
      saida[nome] = o[0];
    } else saida[nome] = v;
  }
  return saida;
}
