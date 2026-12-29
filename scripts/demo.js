// Cria um banco separado, só com dados inventados, para conhecer o sistema: npm run demo
import { rmSync } from 'node:fs';
import { abrirBanco, inserir } from '../src/db.js';
import { criarApp } from '../src/app.js';
import { hashSenha } from '../src/seguranca.js';
import { criarFrete, mudarStatus, cobrancaDoFrete, salvarContrato } from '../src/regras.js';
import { agora, hoje, somarDias, somarMeses } from '../src/util.js';

const arq = 'dados/demo.db';
for (const s of ['', '-wal', '-shm']) rmSync(arq + s, { force: true });
const db = abrirBanco(arq), h = hoje(), mes = h.slice(0, 7);
for (const [nome, papel] of [['Admin Exemplo', 'admin'], ['Financeiro Exemplo', 'financeiro'], ['Operação Exemplo', 'operacao']]) {
  inserir(db, 'usuarios', { nome, papel, email: `${papel}@exemplo.com`, senha_hash: await hashSenha('demonstracao'), criado_em: agora() });
}
const cli = ['Mercado Exemplo', 'Distribuidora Modelo', 'Móveis Fictícios'].map((nome) => inserir(db, 'clientes', { nome, cidade: 'Recife, PE' }));
const mot = [['Motorista Um', 200], ['Motorista Dois', 12]].map(([nome, d]) => inserir(db, 'motoristas', { nome, categoria: 'E', cnh_validade: somarDias(h, d) }));
const vei = [['AAA0A00', 'Caminhão baú exemplo'], ['BBB1B11', 'Caminhão 3/4 exemplo'], ['CCC2C22', 'VUC exemplo']].map(([placa, modelo]) => inserir(db, 'veiculos', { placa, modelo, licenciamento_validade: somarDias(h, 90) }));
const rotas = [['Boa Viagem, Recife', 'Casa Caiada, Olinda'], ['Imbiribeira, Recife', 'Caruaru'], ['Várzea, Recife', 'Piedade, Jaboatão']];
const lanc = (d) => inserir(db, 'lancamentos', { criado_em: agora(), ...d });
for (let i = 0; i < 6; i++) {
  const m = somarMeses(mes, i - 5), dia = `${m}-01`;
  const [origem, destino] = rotas[i % 3];
  const f = criarFrete(db, { cliente_id: cli[i % 3], motorista_id: mot[i % 2], veiculo_id: vei[i % 2], origem, destino, carga: 'Carga de exemplo', peso_kg: 8000, valor: 290000 + i * 35000 }, { vencimento: dia });
  mudarStatus(db, f.id, { status: 'entregue', local: destino, descricao: null });
  db.prepare('UPDATE lancamentos SET pago_em=? WHERE id=?').run(dia, cobrancaDoFrete(db, f.id).id);
  for (const [categoria, valor] of [['Combustível', 88000 + i * 6000], ['Pedágio', 9000], ['Manutenção', 30000 + (i % 3) * 25000]]) {
    lanc({ tipo: 'pagar', descricao: `${categoria} de exemplo`, categoria, valor, vencimento: dia, pago_em: dia, frete_id: f.id, veiculo_id: vei[i % 2] });
  }
}
const novo = (i, prev, st) => {
  const [origem, destino] = rotas[i];
  const f = criarFrete(db, { cliente_id: cli[i], motorista_id: mot[i % 2], veiculo_id: vei[i % 2], origem, destino, carga: 'Carga de exemplo', valor: 48000 + i * 17000, data_coleta: somarDias(h, Math.min(prev, 0)), previsao_entrega: somarDias(h, prev) }, { vencimento: somarDias(h, 5 + i * 9) });
  for (const [status, local, descricao] of st) mudarStatus(db, f.id, { status, local, descricao });
  return f;
};
const f1 = novo(0, 0, [['coletado', 'Boa Viagem, Recife', null], ['em_transito', 'Santo Amaro, Recife', 'A caminho do endereço de entrega']]);
novo(1, -1, [['coletado', 'Imbiribeira, Recife', null]]);
lanc({ tipo: 'pagar', descricao: 'Aluguel do galpão (exemplo)', categoria: 'Aluguel', valor: 350000, vencimento: somarDias(h, 3) });
lanc({ tipo: 'pagar', descricao: 'Troca de pneus (exemplo)', categoria: 'Pneus', valor: 480000, vencimento: somarDias(h, -4), veiculo_id: vei[1] });
// Contratos durante a semana, mudanças no sábado
const sabado = somarDias(h, (6 - new Date(h + 'T12:00:00Z').getUTCDay() + 7) % 7);
salvarContrato(db, null, { cliente_id: cli[0], descricao: 'Entregas do Mercado Exemplo', valor_mensal: 980000, dia_vencimento: 10, inicio: mes + '-01', fim: null, dias: '12345', observacoes: null }, [vei[0]]);
salvarContrato(db, null, { cliente_id: cli[1], descricao: 'Rota da Distribuidora Modelo', valor_mensal: 1120000, dia_vencimento: 5, inicio: mes + '-01', fim: null, dias: '123456', observacoes: null }, [vei[1]]);
criarFrete(db, { cliente_id: cli[2], motorista_id: mot[0], veiculo_id: vei[0], origem: 'Madalena, Recife', destino: 'Candeias, Jaboatão', carga: 'Mudança de apartamento', valor: 95000, data_coleta: sabado, previsao_entrega: sabado });
for (const [nome, tipo, destino, carga] of [['Pessoa Exemplo', 'mudanca', 'Janga, Paulista', 'Geladeira, fogão, cama de casal e 20 caixas'], ['Cliente Teste', 'frete', 'Espinheiro, Recife', 'Sofá de três lugares']]) {
  inserir(db, 'cotacoes', { nome, tipo, origem: 'Torre, Recife', destino, carga, data_coleta: sabado, periodo: 'Manhã', acesso: 'Terceiro andar com elevador', ajudantes: 'Sim', telefone: '(81) 90000-0000', criado_em: agora() });
}
const porta = process.env.PORT ?? 3000;
criarApp(db).listen(porta, '127.0.0.1', () => console.log(`Demonstração em http://localhost:${porta}
Acesso: admin@exemplo.com, financeiro@exemplo.com ou operacao@exemplo.com. Senha: demonstracao
Rastreio de exemplo: ${f1.codigo}`));
