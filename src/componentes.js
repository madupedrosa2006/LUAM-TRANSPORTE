import { html, dataBR, reais, paraCampo, hoje, nomeMes } from './util.js';

export const opcoesUnicas = (m) => Object.entries(m);

export function campo(nome, c, valor) {
  const id = 'c-' + nome;
  const v = valor ?? '';
  const comum = html`id="${id}" name="${nome}" ${c.obrigatorio ? html`required` : ''} ${c.dica ? html`aria-describedby="${id}-d"` : ''}`;
  let el;
  if (c.tipo === 'select') {
    el = html`<select ${comum}>${c.obrigatorio && !c.semVazio ? html`<option value="">Escolha</option>` : ''}${!c.obrigatorio ? html`<option value="">${c.vazio ?? 'Nenhum'}</option>` : ''}
      ${c.opcoes.map(([k, r]) => html`<option value="${k}" ${String(k) === String(v) ? html`selected` : ''}>${r}</option>`)}</select>`;
  } else if (c.tipo === 'textarea') {
    el = html`<textarea ${comum} rows="${c.linhas ?? 3}" maxlength="${c.max ?? 2000}">${v}</textarea>`;
  } else {
    const tipo = { date: 'date', email: 'email', tel: 'tel', password: 'password' }[c.tipo] ?? 'text';
    const texto = c.tipo === 'dinheiro' && typeof v === 'number' ? paraCampo(v) : v;
    const modo = c.tipo === 'dinheiro' ? html`inputmode="decimal" placeholder="0,00"` : c.tipo === 'numero' ? html`inputmode="numeric"` : '';
    el = html`<input type="${tipo}" ${comum} ${modo} value="${texto}" maxlength="${c.max ?? 200}" ${c.auto ? html`autocomplete="${c.auto}"` : ''}>`;
  }
  return html`<div class="campo ${c.largo ? 'largo' : ''}"><label for="${id}">${c.rotulo}${c.obrigatorio ? '' : html` <span class="opcional">opcional</span>`}</label>${el}${c.dica ? html`<p class="dica" id="${id}-d">${c.dica}</p>` : ''}</div>`;
}
export const campos = (defs, valores = {}) => Object.entries(defs).map(([n, c]) => campo(n, c, valores[n]));
export const caixaErro = (m) => (m ? html`<p class="alerta erro" role="alert">${m}</p>` : '');
export const etiqueta = (chave, texto) => html`<span class="etiqueta e-${chave}">${texto}</span>`;
export const vazio = (texto, acao) => html`<div class="vazio"><p>${texto}</p>${acao ?? ''}</div>`;

export function situacao(l) {
  if (l.pago_em) return etiqueta('ok', `${l.tipo === 'receber' ? 'Recebido' : 'Pago'} em ${dataBR(l.pago_em)}`);
  if (l.vencimento < hoje()) return etiqueta('atraso', 'Vencido');
  if (l.vencimento === hoje()) return etiqueta('atencao', 'Vence hoje');
  return etiqueta('aberto', 'Em aberto');
}

/** Barras agrupadas de entradas e saídas. O painel.js acrescenta a dica ao passar o mouse. */
export function graficoFluxo(meses) {
  const L = 640, A = 230, base = 196, topo = 14, esq = 62;
  const bruto = Math.max(...meses.flatMap((m) => [m.entradas, m.saidas]), 1) / 100;
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const maximo = [1, 2, 4, 5, 10].map((x) => x * pot).find((x) => x >= bruto) * 100;
  const y = (v) => base - (v / maximo) * (base - topo);
  const passo = (L - esq) / meses.length, larg = 22;
  const barra = (x, v, cl) => {
    if (!v) return '';
    const h = Math.max(base - y(v), 2), r = Math.min(4, h);
    return html`<path class="${cl}" d="M${x},${base} v${-(h - r)} q0,${-r} ${r},${-r} h${larg - 2 * r} q${r},0 ${r},${r} v${h - r} z"/>`;
  };
  const curto = (c) => (c / 100).toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
  return html`<figure class="grafico">
    <div class="legenda"><span><i class="g-entradas"></i>Entradas</span><span><i class="g-saidas"></i>Saídas</span></div>
    <div class="rolar"><svg viewBox="0 0 ${L} ${A}" role="img" aria-label="Entradas e saídas dos últimos ${meses.length} meses. Os valores estão na tabela abaixo.">
      ${[0, 0.5, 1].map((f) => html`<line class="grade" x1="${esq}" x2="${L}" y1="${y(maximo * f)}" y2="${y(maximo * f)}"/><text x="${esq - 10}" y="${y(maximo * f) + 4}" text-anchor="end">${curto(maximo * f)}</text>`)}
      ${meses.map((m, i) => {
        const cx = esq + passo * i + passo / 2;
        return html`<g class="mes" tabindex="0" data-dica="${nomeMes(m.mes)}|Entradas: ${reais(m.entradas)}|Saídas: ${reais(m.saidas)}|Saldo: ${reais(m.entradas - m.saidas)}">
          <rect class="alvo" x="${esq + passo * i}" y="0" width="${passo}" height="${A}"/>
          ${barra(cx - larg - 1, m.entradas, 'g-entradas')}${barra(cx + 1, m.saidas, 'g-saidas')}
          <text x="${cx}" y="${base + 20}" text-anchor="middle">${nomeMes(m.mes, 'short')}</text></g>`;
      })}</svg></div>
    <details><summary>Ver em tabela</summary><div class="rolar"><table><thead><tr><th>Mês</th><th class="n">Entradas</th><th class="n">Saídas</th><th class="n">Saldo</th></tr></thead>
      <tbody>${meses.map((m) => html`<tr><td>${nomeMes(m.mes)}</td><td class="n">${reais(m.entradas)}</td><td class="n">${reais(m.saidas)}</td><td class="n">${reais(m.entradas - m.saidas)}</td></tr>`)}</tbody></table></div></details>
  </figure>`;
}
