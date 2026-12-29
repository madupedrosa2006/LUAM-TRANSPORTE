// Regras do negócio: tudo o que liga cotação, frete e financeiro passa por aqui.
import { randomInt } from 'node:crypto';
import { inserir, atualizar } from './db.js';
import { agora, hoje, somarDias, somarMeses, diaNoMes, ErroDeFormulario } from './util.js';

export const STATUS_FRETE = {
  agendado: 'Agendado', coletado: 'Coletado', em_transito: 'Em trânsito', entregue: 'Entregue', cancelado: 'Cancelado',
};
export const STATUS_COTACAO = { nova: 'Nova', respondida: 'Respondida', aprovada: 'Aprovada', recusada: 'Recusada' };
export const TIPOS_COTACAO = { frete: 'Frete rápido', mudanca: 'Mudança', empresa: 'Entregas para empresa, por contrato', outro: 'Outro serviço' };
export const CATEGORIAS = {
  receber: ['Frete', 'Contrato', 'Outras receitas'],
  pagar: ['Combustível', 'Pedágio', 'Manutenção', 'Pneus', 'Salários', 'Diárias', 'Seguro', 'Impostos e taxas',
    'Aluguel', 'Escritório', 'Outras despesas'],
};
const PROXIMOS = {
  agendado: ['coletado', 'em_transito', 'entregue', 'cancelado'],
  coletado: ['em_transito', 'entregue', 'cancelado'],
  em_transito: ['em_transito', 'entregue', 'cancelado'],
  entregue: [], cancelado: [],
};
export const proximosStatus = (s) => PROXIMOS[s];

export const PADRAO_CONFIG = {
  nome: 'LUAM Transportes', cnpj: '', telefone: '', whatsapp: '', email: '', endereco: '',
  chamada: 'Frete rápido e mudança no Recife e região.',
  apresentacao: 'Conte o que precisa levar e receba o valor. Nos fins de semana, normalmente temos mais caminhões disponíveis.',
  servicos: 'Frete rápido: Buscamos e entregamos no Recife e na região metropolitana.\n'
    + 'Mudança: Levamos móveis e caixas de um endereço ao outro.\n'
    + 'Entregas para empresas: Atendimento por contrato na região metropolitana e no interior.',
};
export const lerConfig = (db) => ({
  ...PADRAO_CONFIG,
  ...Object.fromEntries(db.prepare('SELECT chave, valor FROM config').all().map((r) => [r.chave, r.valor])),
});

// O código é sorteado, e não sequencial, para ninguém descobrir fretes de outros clientes.
const LETRAS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const sortearCodigo = () => 'LT-' + Array.from({ length: 8 }, () => LETRAS[randomInt(LETRAS.length)]).join('');

/** Cria o frete, o primeiro evento do rastreio e a conta a receber, tudo ou nada. */
export function criarFrete(db, dados, { vencimento, cotacaoId } = {}) {
  return db.transaction(() => {
    if (cotacaoId) {
      const c = db.prepare('SELECT frete_id FROM cotacoes WHERE id=?').get(cotacaoId);
      if (!c) throw new ErroDeFormulario('Cotação não encontrada.');
      if (c.frete_id) throw new ErroDeFormulario('Esta cotação já virou frete.');
    }
    const codigo = sortearCodigo();
    const id = inserir(db, 'fretes', { ...dados, codigo, status: 'agendado', criado_em: agora() });
    inserir(db, 'frete_eventos', { frete_id: id, status: 'agendado', local: dados.origem, descricao: null, criado_em: agora() });
    sincronizarCobranca(db, id, vencimento);
    if (cotacaoId) atualizar(db, 'cotacoes', cotacaoId, { status: 'aprovada', frete_id: id, valor: dados.valor });
    return { id, codigo };
  })();
}

export function editarFrete(db, id, dados, { vencimento } = {}) {
  db.transaction(() => {
    const f = db.prepare('SELECT * FROM fretes WHERE id=?').get(id);
    if (f.status === 'cancelado') throw new ErroDeFormulario('Um frete cancelado não pode ser alterado.');
    const cob = cobrancaDoFrete(db, id);
    if (cob?.pago_em && (dados.valor !== f.valor || dados.cliente_id !== f.cliente_id)) {
      throw new ErroDeFormulario('Este frete já foi recebido. Para mudar o valor ou o cliente, desfaça o recebimento no financeiro.');
    }
    atualizar(db, 'fretes', id, dados);
    if (!cob?.pago_em) sincronizarCobranca(db, id, vencimento);
  })();
}

export const cobrancaDoFrete = (db, id) =>
  db.prepare('SELECT * FROM lancamentos WHERE frete_id=? AND cobranca_frete=1').get(id);

function sincronizarCobranca(db, id, vencimento) {
  const f = db.prepare('SELECT * FROM fretes WHERE id=?').get(id);
  const cob = cobrancaDoFrete(db, id);
  if (!f.valor) { if (cob) db.prepare('DELETE FROM lancamentos WHERE id=?').run(cob.id); return; }
  const dados = {
    valor: f.valor, cliente_id: f.cliente_id, descricao: `Frete ${f.codigo}: ${f.origem} a ${f.destino}`,
    vencimento: vencimento ?? cob?.vencimento ?? somarDias(hoje(), 30),
  };
  if (cob) atualizar(db, 'lancamentos', cob.id, dados);
  else inserir(db, 'lancamentos', { ...dados, tipo: 'receber', categoria: 'Frete', frete_id: id, cobranca_frete: 1, criado_em: agora() });
}

/** Avança o frete. Cancelar apaga a cobrança em aberto; uma cobrança já recebida impede o cancelamento. */
export function mudarStatus(db, id, { status, local, descricao }) {
  db.transaction(() => {
    const f = db.prepare('SELECT * FROM fretes WHERE id=?').get(id);
    if (!PROXIMOS[f.status].includes(status)) {
      throw new ErroDeFormulario(`Um frete "${STATUS_FRETE[f.status]}" não pode passar para "${STATUS_FRETE[status]}".`);
    }
    if (status === 'cancelado') {
      if (cobrancaDoFrete(db, id)?.pago_em) {
        throw new ErroDeFormulario('Este frete já foi recebido. Desfaça o recebimento no financeiro antes de cancelar.');
      }
      db.prepare('DELETE FROM lancamentos WHERE frete_id=? AND cobranca_frete=1').run(id);
    }
    atualizar(db, 'fretes', id, { status });
    inserir(db, 'frete_eventos', { frete_id: id, status, local, descricao, criado_em: agora() });
  })();
}

// ---------- Contratos ----------
export const DIAS_CONTRATO = [['12345', 'Segunda a sexta'], ['123456', 'Segunda a sábado'], ['0123456', 'Todos os dias']];

const vencimentoDe = (c, mes) => {
  const v = diaNoMes(mes, c.dia_vencimento);
  return v < c.inicio ? c.inicio : v;
};

/** Cria as cobranças que faltam até o mês que vem. Pode rodar quantas vezes for preciso: gerado_ate evita repetição. */
export function gerarCobrancas(db) {
  const atual = hoje().slice(0, 7), limite = somarMeses(atual, 1);
  db.transaction(() => {
    for (const c of db.prepare('SELECT * FROM contratos WHERE ativo=1 AND valor_mensal>0').all()) {
      const inicio = c.inicio.slice(0, 7);
      let mes = c.gerado_ate ? somarMeses(c.gerado_ate, 1) : atual;
      if (mes < inicio) mes = inicio;
      for (; mes <= limite && (!c.fim || mes <= c.fim.slice(0, 7)); mes = somarMeses(mes, 1)) {
        inserir(db, 'lancamentos', {
          tipo: 'receber', categoria: 'Contrato', descricao: `${c.descricao}, ${mes.split('-').reverse().join('/')}`,
          valor: c.valor_mensal, vencimento: vencimentoDe(c, mes), cliente_id: c.cliente_id, contrato_id: c.id, competencia: mes, criado_em: agora(),
        });
        atualizar(db, 'contratos', c.id, { gerado_ate: mes });
      }
    }
  })();
}

/** Salva o contrato e refaz as cobranças em aberto deste mês em diante. As já recebidas não mudam. */
export function salvarContrato(db, id, dados, veiculos) {
  if (dados.fim && dados.fim < dados.inicio) throw new ErroDeFormulario('O fim do contrato não pode ser antes do início.');
  return db.transaction(() => {
    if (id) atualizar(db, 'contratos', id, dados); else id = inserir(db, 'contratos', dados);
    db.prepare('DELETE FROM contrato_veiculos WHERE contrato_id=?').run(id);
    for (const veiculo_id of veiculos) inserir(db, 'contrato_veiculos', { contrato_id: id, veiculo_id });
    refazerCobrancas(db, id);
    return id;
  })();
}
export function alternarContrato(db, id, ativo) {
  db.transaction(() => { atualizar(db, 'contratos', id, { ativo }); refazerCobrancas(db, id); })();
}
function refazerCobrancas(db, id) {
  const atual = hoje().slice(0, 7);
  db.prepare('DELETE FROM lancamentos WHERE contrato_id=? AND pago_em IS NULL AND competencia>=?').run(id, atual);
  const { m } = db.prepare('SELECT max(competencia) m FROM lancamentos WHERE contrato_id=? AND competencia>=?').get(id, atual);
  atualizar(db, 'contratos', id, { gerado_ate: m ?? somarMeses(atual, -1) });
  gerarCobrancas(db);
}

// ---------- Agenda dos caminhões ----------
/** O que ocupa cada veículo em cada dia. Chaves: "veiculo|dia" e "0|dia" para fretes ainda sem veículo. */
export function agenda(db, dias) {
  const mapa = new Map();
  const por = (v, d, item) => { const k = `${v}|${d}`; mapa.set(k, [...(mapa.get(k) ?? []), item]); };
  const de = dias[0], ate = dias.at(-1);
  const contratos = db.prepare(`SELECT cv.veiculo_id, k.dias, k.inicio, k.fim, c.nome FROM contratos k
    JOIN contrato_veiculos cv ON cv.contrato_id=k.id JOIN clientes c ON c.id=k.cliente_id
    WHERE k.ativo=1 AND k.inicio<=? AND coalesce(k.fim, '9999')>=?`).all(ate, de);
  const fretes = db.prepare(`SELECT f.id, f.veiculo_id, f.origem, f.destino, f.data_coleta ini, c.nome,
    max(f.data_coleta, coalesce(f.previsao_entrega, f.data_coleta)) fim FROM fretes f JOIN clientes c ON c.id=f.cliente_id
    WHERE f.status<>'cancelado' AND f.data_coleta<=? AND max(f.data_coleta, coalesce(f.previsao_entrega, f.data_coleta))>=? ORDER BY f.id`).all(ate, de);
  for (const d of dias) {
    const semana = String(new Date(d + 'T12:00:00Z').getUTCDay());
    for (const c of contratos) if (c.dias.includes(semana) && c.inicio <= d && (!c.fim || c.fim >= d)) por(c.veiculo_id, d, { tipo: 'contrato', nome: c.nome });
    for (const f of fretes) if (f.ini <= d && f.fim >= d) por(f.veiculo_id ?? 0, d, { tipo: 'frete', ...f });
  }
  return mapa;
}

/** Aviso, e não bloqueio: um caminhão pode fazer mais de um frete no mesmo dia. */
export function avisoDeConflito(db, freteId) {
  const f = db.prepare('SELECT * FROM fretes WHERE id=?').get(freteId);
  if (!f.veiculo_id || !f.data_coleta) return '';
  const itens = (agenda(db, [f.data_coleta]).get(`${f.veiculo_id}|${f.data_coleta}`) ?? []).filter((i) => i.id !== f.id);
  return itens.length ? ` Atenção: o caminhão já está ocupado nesse dia com ${itens.map((i) => i.nome).join(' e ')}.` : '';
}

// ---------- Números do financeiro ----------
export function resumoFinanceiro(db) {
  const h = hoje(); const mes = h.slice(0, 7);
  return db.prepare(`SELECT
    coalesce(sum(CASE WHEN tipo='receber' AND pago_em IS NULL THEN valor END),0) a_receber,
    coalesce(sum(CASE WHEN tipo='pagar' AND pago_em IS NULL THEN valor END),0) a_pagar,
    coalesce(sum(CASE WHEN tipo='receber' AND pago_em IS NULL AND vencimento<@h THEN valor END),0) receber_vencido,
    coalesce(sum(CASE WHEN tipo='pagar' AND pago_em IS NULL AND vencimento<@h THEN valor END),0) pagar_vencido,
    coalesce(sum(CASE WHEN tipo='receber' AND substr(pago_em,1,7)=@mes THEN valor END),0) recebido_mes,
    coalesce(sum(CASE WHEN tipo='pagar' AND substr(pago_em,1,7)=@mes THEN valor END),0) pago_mes
    FROM lancamentos`).get({ h, mes });
}

export function fluxoMensal(db, ultimoMes, n = 6) {
  const linhas = db.prepare(`SELECT substr(pago_em,1,7) mes,
    sum(CASE WHEN tipo='receber' THEN valor ELSE 0 END) entradas,
    sum(CASE WHEN tipo='pagar' THEN valor ELSE 0 END) saidas
    FROM lancamentos WHERE substr(pago_em,1,7) BETWEEN ? AND ? GROUP BY 1`).all(somarMeses(ultimoMes, 1 - n), ultimoMes);
  return Array.from({ length: n }, (_, i) => {
    const mes = somarMeses(ultimoMes, i + 1 - n);
    return linhas.find((l) => l.mes === mes) ?? { mes, entradas: 0, saidas: 0 };
  });
}

export function relatorioDoMes(db, mes) {
  return {
    categorias: db.prepare(`SELECT tipo, categoria, sum(valor) total FROM lancamentos
      WHERE substr(pago_em,1,7)=? GROUP BY 1,2 ORDER BY total DESC`).all(mes),
    veiculos: db.prepare(`SELECT v.placa, v.modelo,
        sum(CASE WHEN l.tipo='receber' THEN l.valor ELSE 0 END) entradas,
        sum(CASE WHEN l.tipo='pagar' THEN l.valor ELSE 0 END) saidas
      FROM lancamentos l LEFT JOIN fretes f ON f.id=l.frete_id
      JOIN veiculos v ON v.id=coalesce(l.veiculo_id, f.veiculo_id)
      WHERE substr(l.pago_em,1,7)=? GROUP BY v.id ORDER BY entradas-saidas DESC`).all(mes),
    clientes: db.prepare(`SELECT c.nome, sum(l.valor) total FROM lancamentos l JOIN clientes c ON c.id=l.cliente_id
      WHERE l.tipo='receber' AND substr(l.pago_em,1,7)=? GROUP BY c.id ORDER BY total DESC LIMIT 10`).all(mes),
  };
}
