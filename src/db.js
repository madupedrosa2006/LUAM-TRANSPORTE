import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS config (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL CHECK (papel IN ('admin','financeiro','operacao')),
  ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessoes (
  token_hash TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL, expira_em INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, documento TEXT, email TEXT, telefone TEXT,
  cidade TEXT, observacoes TEXT, ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS motoristas (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, telefone TEXT, cnh TEXT, categoria TEXT,
  cnh_validade TEXT, ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS veiculos (
  id INTEGER PRIMARY KEY, placa TEXT NOT NULL UNIQUE, modelo TEXT, tipo TEXT,
  capacidade_kg INTEGER, licenciamento_validade TEXT, ativo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS fretes (
  id INTEGER PRIMARY KEY, codigo TEXT NOT NULL UNIQUE,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  motorista_id INTEGER REFERENCES motoristas(id),
  veiculo_id INTEGER REFERENCES veiculos(id),
  origem TEXT NOT NULL, destino TEXT NOT NULL, carga TEXT, peso_kg INTEGER,
  valor INTEGER NOT NULL CHECK (valor >= 0),
  data_coleta TEXT, previsao_entrega TEXT, observacoes TEXT,
  status TEXT NOT NULL DEFAULT 'agendado'
    CHECK (status IN ('agendado','coletado','em_transito','entregue','cancelado')),
  criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS frete_eventos (
  id INTEGER PRIMARY KEY,
  frete_id INTEGER NOT NULL REFERENCES fretes(id) ON DELETE CASCADE,
  status TEXT NOT NULL, local TEXT, descricao TEXT, criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cotacoes (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, empresa TEXT, email TEXT, telefone TEXT,
  tipo TEXT NOT NULL DEFAULT 'frete' CHECK (tipo IN ('frete','mudanca','empresa','outro')),
  origem TEXT NOT NULL, destino TEXT, carga TEXT NOT NULL, peso_kg INTEGER,
  data_coleta TEXT, periodo TEXT, acesso TEXT, ajudantes TEXT, mensagem TEXT,
  status TEXT NOT NULL DEFAULT 'nova' CHECK (status IN ('nova','respondida','aprovada','recusada')),
  valor INTEGER, frete_id INTEGER REFERENCES fretes(id), criado_em TEXT NOT NULL
);

-- Caminhões que trabalham para outras empresas. dias usa 0=domingo ... 6=sábado.
-- gerado_ate é o último mês cujas cobranças já foram criadas.
CREATE TABLE IF NOT EXISTS contratos (
  id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  descricao TEXT NOT NULL, valor_mensal INTEGER, dia_vencimento INTEGER NOT NULL,
  inicio TEXT NOT NULL, fim TEXT, dias TEXT NOT NULL, observacoes TEXT,
  ativo INTEGER NOT NULL DEFAULT 1, gerado_ate TEXT
);
CREATE TABLE IF NOT EXISTS contrato_veiculos (
  contrato_id INTEGER NOT NULL REFERENCES contratos(id) ON DELETE CASCADE,
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id), PRIMARY KEY (contrato_id, veiculo_id)
);

-- Valores sempre em centavos. cobranca_frete=1 marca a conta a receber criada pelo próprio frete.
CREATE TABLE IF NOT EXISTS lancamentos (
  id INTEGER PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('receber','pagar')),
  descricao TEXT NOT NULL, categoria TEXT NOT NULL,
  valor INTEGER NOT NULL CHECK (valor > 0),
  vencimento TEXT NOT NULL, pago_em TEXT,
  cliente_id INTEGER REFERENCES clientes(id), fornecedor TEXT,
  frete_id INTEGER REFERENCES fretes(id), veiculo_id INTEGER REFERENCES veiculos(id),
  cobranca_frete INTEGER NOT NULL DEFAULT 0,
  contrato_id INTEGER REFERENCES contratos(id), competencia TEXT, criado_em TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uma_cobranca_por_frete ON lancamentos(frete_id) WHERE cobranca_frete = 1;
CREATE UNIQUE INDEX IF NOT EXISTS uma_cobranca_por_mes ON lancamentos(contrato_id, competencia) WHERE contrato_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS lanc_venc ON lancamentos(vencimento);
CREATE INDEX IF NOT EXISTS lanc_pago ON lancamentos(pago_em);

CREATE TABLE IF NOT EXISTS historico (
  id INTEGER PRIMARY KEY, usuario_id INTEGER REFERENCES usuarios(id),
  acao TEXT NOT NULL, criado_em TEXT NOT NULL
);
`;

export function abrirBanco(caminho) {
  if (caminho !== ':memory:') mkdirSync(dirname(caminho), { recursive: true });
  const db = new Database(caminho);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(ESQUEMA);
  return db;
}

/** INSERT a partir de um objeto. Os nomes de coluna vêm sempre do código, nunca do usuário. */
export function inserir(db, tabela, dados) {
  const c = Object.keys(dados);
  return db.prepare(`INSERT INTO ${tabela} (${c.join(',')}) VALUES (${c.map((k) => '@' + k).join(',')})`)
    .run(dados).lastInsertRowid;
}
export function atualizar(db, tabela, id, dados) {
  return db.prepare(`UPDATE ${tabela} SET ${Object.keys(dados).map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`)
    .run({ ...dados, id }).changes;
}
