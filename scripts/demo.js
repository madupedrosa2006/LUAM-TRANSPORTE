// Cria um banco separado, só com dados inventados, para conhecer o sistema: npm run demo
import { rmSync } from 'node:fs';
import { abrirBanco, inserir } from '../src/db.js';
import { criarApp } from '../src/app.js';
import { hashSenha } from '../src/seguranca.js';
import { criarFrete, mudarStatus, cobrancaDoFrete } from '../src/regras.js';
import { agora, hoje, somarDias, somarMeses } from '../src/util.js';

const arq = 'dados/demo.db';
for (const s of ['', '-wal', '-shm']) rmSync(arq + s, { force: true });
const db = abrirBanco(arq), h = hoje(), mes = h.slice(0, 7);
for (const [nome, papel] of [['Admin Exemplo', 'admin'], ['Financeiro Exemplo', 'financeiro'], ['Operação Exemplo', 'operacao']]) {
  inserir(db, 'usuarios', { nome, papel, email: `${papel}@exemplo.com`, senha_hash: await hashSenha('demonstracao'), criado_em: agora() });
}
const cli = ['Mercado Exemplo', 'Construtora Modelo', 'Móveis Fictícios'].map((nome) => inserir(db, 'clientes', { nome, cidade: 'Fortaleza, CE' }));
const mot = [['Motorista Um', 200], ['Motorista Dois', 12]].map(([nome, d]) => inserir(db, 'motoristas', { nome, categoria: 'E', cnh_validade: somarDias(h, d) }));
const vei = [['AAA0A00', 'Truck exemplo'], ['BBB1B11', 'Carreta exemplo']].map(([placa, modelo]) => inserir(db, 'veiculos', { placa, modelo, licenciamento_validade: somarDias(h, 90) }));
const rotas = [['Fortaleza, CE', 'Recife, PE'], ['Fortaleza, CE', 'Natal, RN'], ['Sobral, CE', 'Teresina, PI']];
const lanc = (d) => inserir(db, 'lancamentos', { criado_em: agora(), ...d });
for (let i = 0; i < 6; i++) {
  const m = somarMeses(mes, i - 5), dia = `${m}-01`;
  const [origem, destino] = rotas[i % 3];
  const f = criarFrete(db, { cliente_id: cli[i % 3], motorista_id: mot[i % 2], veiculo_id: vei[i % 2], origem, destino, carga: 'Carga de exemplo', peso_kg: 8000, valor: 900000 + i * 110000 }, { vencimento: dia });
  mudarStatus(db, f.id, { status: 'entregue', local: destino, descricao: null });
  db.prepare('UPDATE lancamentos SET pago_em=? WHERE id=?').run(dia, cobrancaDoFrete(db, f.id).id);
  for (const [categoria, valor] of [['Combustível', 310000 + i * 21000], ['Pedágio', 42000], ['Manutenção', 80000 + (i % 3) * 90000]]) {
    lanc({ tipo: 'pagar', descricao: `${categoria} de exemplo`, categoria, valor, vencimento: dia, pago_em: dia, frete_id: f.id, veiculo_id: vei[i % 2] });
  }
}
const novo = (i, prev, st) => {
  const [origem, destino] = rotas[i];
  const f = criarFrete(db, { cliente_id: cli[i], motorista_id: mot[i % 2], veiculo_id: vei[i % 2], origem, destino, carga: 'Carga de exemplo', valor: 640000 + i * 95000, data_coleta: h, previsao_entrega: somarDias(h, prev) }, { vencimento: somarDias(h, 5 + i * 9) });
  for (const [status, local, descricao] of st) mudarStatus(db, f.id, { status, local, descricao });
  return f;
};
const f1 = novo(0, 2, [['coletado', 'Fortaleza, CE', null], ['em_transito', 'Mossoró, RN', 'Parada para descanso do motorista']]);
novo(1, -1, [['coletado', 'Fortaleza, CE', null]]); novo(2, 6, []);
lanc({ tipo: 'pagar', descricao: 'Aluguel do galpão (exemplo)', categoria: 'Aluguel', valor: 350000, vencimento: somarDias(h, 3) });
lanc({ tipo: 'pagar', descricao: 'Troca de pneus (exemplo)', categoria: 'Pneus', valor: 480000, vencimento: somarDias(h, -4), veiculo_id: vei[1] });
for (const [nome, tipo, destino, carga] of [['Pessoa Exemplo', 'transporte', 'Natal, RN', '12 paletes de alimentos'], ['Cliente Teste', 'locacao', null, 'Caminhão por uma semana']]) {
  inserir(db, 'cotacoes', { nome, tipo, origem: 'Fortaleza, CE', destino, carga, telefone: '(85) 90000-0000', criado_em: agora() });
}
const porta = process.env.PORT ?? 3000;
criarApp(db).listen(porta, '127.0.0.1', () => console.log(`Demonstração em http://localhost:${porta}
Acesso: admin@exemplo.com, financeiro@exemplo.com ou operacao@exemplo.com. Senha: demonstracao
Rastreio de exemplo: ${f1.codigo}`));
