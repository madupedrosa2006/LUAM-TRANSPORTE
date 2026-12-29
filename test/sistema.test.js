import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirBanco, inserir } from '../src/db.js';
import { criarApp } from '../src/app.js';
import { hashSenha } from '../src/seguranca.js';
import { cobrancaDoFrete, fluxoMensal, gerarCobrancas, agenda } from '../src/regras.js';
import { centavos, hoje, somarDias, somarMeses } from '../src/util.js';

const db = abrirBanco(':memory:');
let srv, url; const cookies = {}, tokens = {};
const um = (s, ...p) => db.prepare(s).get(...p);
async function pedir(caminho, { quem, corpo, csrf = true } = {}) {
  const headers = quem ? { cookie: cookies[quem] } : {};
  const body = corpo && new URLSearchParams({ ...(quem && csrf ? { _csrf: tokens[quem] } : {}), ...corpo });
  const r = await fetch(url + caminho, { method: corpo ? 'POST' : 'GET', headers, body, redirect: 'manual' });
  return { status: r.status, texto: await r.text(), local: r.headers.get('location'), cookie: r.headers.getSetCookie() };
}
before(async () => {
  for (const papel of ['admin', 'financeiro', 'operacao']) {
    inserir(db, 'usuarios', { nome: papel, email: `${papel}@x.com`, papel, senha_hash: await hashSenha('senha-de-teste'), criado_em: 'x' });
  }
  srv = criarApp(db).listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
  url = `http://127.0.0.1:${srv.address().port}`;
  for (const p of ['admin', 'financeiro', 'operacao']) {
    const r = await pedir('/entrar', { corpo: { email: `${p}@x.com`, senha: 'senha-de-teste' } });
    assert.equal(r.status, 303);
    cookies[p] = r.cookie[0].split(';')[0];
    tokens[p] = um('SELECT csrf FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id WHERE papel=?', p).csrf;
  }
});
after(() => srv.close());

test('lê valores em reais', () => {
  for (const [t, v] of [['1.234,56', 123456], ['1234,5', 123450], ['1234.56', 123456], ['1.234', 123400], ['R$ 50', 5000], ['abc', null], ['-5', null], ['1,2,3', null]]) assert.equal(centavos(t), v, t);
});

test('painel exige login, papel certo e token do formulário', async () => {
  assert.equal((await pedir('/painel/financeiro')).local, '/entrar');
  for (const p of ['/painel/financeiro', '/painel/contratos', '/painel/relatorios', '/painel/financeiro/exportar.csv', '/painel/usuarios', '/painel/empresa', '/painel/historico']) assert.equal((await pedir(p, { quem: 'operacao' })).status, 403, p);
  for (const p of ['/painel/cotacoes', '/painel/usuarios', '/painel/veiculos']) assert.equal((await pedir(p, { quem: 'financeiro' })).status, 403, p);
  assert.equal((await pedir('/painel/clientes/novo', { quem: 'admin', corpo: { nome: 'X' }, csrf: false })).status, 403);
  assert.ok(!(await pedir('/painel', { quem: 'operacao' })).texto.includes('A receber'));
});

test('todas as telas abrem para a administração', async () => {
  for (const p of ['', '/cotacoes', '/fretes', '/agenda', '/contratos', '/contratos/novo', '/fretes/novo', '/financeiro', '/financeiro/novo?tipo=pagar', '/financeiro/novo?tipo=receber', '/relatorios', '/clientes', '/clientes/novo', '/motoristas/novo', '/veiculos/novo', '/empresa', '/usuarios', '/usuarios/novo', '/historico', '/senha']) assert.equal((await pedir('/painel' + p, { quem: 'admin' })).status, 200, p);
  assert.equal((await pedir('/painel/fretes/9999', { quem: 'admin' })).status, 404);
});

test('do pedido no site até o dinheiro recebido', async () => {
  const pedido = { tipo: 'mudanca', nome: '<script>x</script>', origem: 'Fortaleza', destino: 'Natal', carga: 'Caixas', telefone: '85900000000' };
  assert.equal((await pedir('/cotacao', { corpo: { ...pedido, telefone: '' } })).status, 422);
  assert.equal((await pedir('/cotacao', { corpo: { ...pedido, destino: '' } })).status, 422);
  assert.equal((await pedir('/cotacao', { corpo: pedido })).status, 303);
  const cot = um('SELECT * FROM cotacoes');
  assert.ok(!(await pedir(`/painel/cotacoes/${cot.id}`, { quem: 'operacao' })).texto.includes('<script>x'));

  const frete = { cotacao: cot.id, cliente_id: 'novo', origem: 'Fortaleza', destino: 'Natal', valor: '2.500,00' };
  assert.equal((await pedir('/painel/fretes/novo', { quem: 'operacao', corpo: frete })).status, 303);
  assert.equal((await pedir('/painel/fretes/novo', { quem: 'operacao', corpo: frete })).status, 422, 'a mesma cotação não vira dois fretes');
  assert.equal(um('SELECT count(*) n FROM clientes').n, 1);
  const f = um('SELECT * FROM fretes');
  assert.equal(cobrancaDoFrete(db, f.id).valor, 250000);

  assert.equal((await pedir(`/painel/fretes/${f.id}/editar`, { quem: 'operacao', corpo: { cliente_id: f.cliente_id, origem: 'Fortaleza', destino: 'Natal', valor: '3000' } })).status, 303);
  assert.equal(cobrancaDoFrete(db, f.id).valor, 300000);
  await pedir(`/painel/fretes/${f.id}/despesa`, { quem: 'operacao', corpo: { categoria: 'Combustível', valor: '800', vencimento: hoje(), pago: 'sim' } });
  await pedir(`/painel/fretes/${f.id}/status`, { quem: 'operacao', corpo: { status: 'em_transito', local: 'Mossoró' } });

  const rastreio = (await pedir(`/rastreio?codigo=${f.codigo.toLowerCase()}`)).texto;
  assert.ok(rastreio.includes('Mossoró') && !rastreio.includes('3.000') && !rastreio.includes('script&gt;'));
  assert.equal((await pedir('/rastreio?codigo=LT-AAAAAAAA')).status, 404);

  const cob = cobrancaDoFrete(db, f.id);
  assert.equal((await pedir(`/painel/financeiro/${cob.id}/pagar`, { quem: 'financeiro', corpo: { pago_em: somarDias(hoje(), 1) } })).status, 422);
  assert.equal((await pedir(`/painel/financeiro/${cob.id}/excluir`, { quem: 'financeiro', corpo: {} })).status, 422);
  assert.equal((await pedir(`/painel/financeiro/${cob.id}/pagar`, { quem: 'financeiro', corpo: {} })).status, 303);
  const m = fluxoMensal(db, hoje().slice(0, 7)).at(-1);
  assert.deepEqual([m.entradas, m.saidas], [300000, 80000]);
  assert.equal((await pedir(`/painel/fretes/${f.id}/status`, { quem: 'operacao', corpo: { status: 'cancelado' } })).status, 422, 'frete recebido não é cancelado');
  assert.equal((await pedir(`/painel/fretes/${f.id}`, { quem: 'admin' })).status, 200);
  assert.equal((await pedir('/painel/relatorios', { quem: 'financeiro' })).status, 200);
});

test('cancelar frete remove a cobrança em aberto', async () => {
  const c = um('SELECT id FROM clientes').id;
  await pedir('/painel/fretes/novo', { quem: 'operacao', corpo: { cliente_id: c, origem: 'A', destino: 'B', valor: '100' } });
  const f = um('SELECT * FROM fretes ORDER BY id DESC');
  await pedir(`/painel/fretes/${f.id}/status`, { quem: 'operacao', corpo: { status: 'cancelado' } });
  assert.equal(cobrancaDoFrete(db, f.id), undefined);
});

test('contrato gera uma cobrança por mês e ocupa a agenda só nos dias combinados', async () => {
  const mes = hoje().slice(0, 7), cliente = um('SELECT id FROM clientes').id;
  const v = inserir(db, 'veiculos', { placa: 'AAA0A00' });
  const corpo = { cliente_id: cliente, descricao: 'Rota', valor_mensal: '5.000', dia_vencimento: '31', inicio: mes + '-01', dias: '12345', [`v_${v}`]: '1' };
  assert.equal((await pedir('/painel/contratos/novo', { quem: 'financeiro', corpo })).status, 303);
  const k = um('SELECT id FROM contratos').id;
  const cobs = () => db.prepare('SELECT * FROM lancamentos WHERE contrato_id=? ORDER BY competencia').all(k);
  gerarCobrancas(db);
  assert.deepEqual(cobs().map((c) => [c.competencia, c.valor]), [[mes, 500000], [somarMeses(mes, 1), 500000]]);

  await pedir(`/painel/financeiro/${cobs()[0].id}/pagar`, { quem: 'financeiro', corpo: {} });
  await pedir(`/painel/contratos/${k}`, { quem: 'financeiro', corpo: { ...corpo, valor_mensal: '6.000' } });
  assert.deepEqual(cobs().map((c) => c.valor), [500000, 600000], 'mês recebido não muda');

  await pedir(`/painel/financeiro/${cobs()[1].id}/excluir`, { quem: 'financeiro', corpo: {} });
  gerarCobrancas(db);
  assert.equal(cobs().length, 1, 'cobrança excluída não volta sozinha');
  await pedir(`/painel/contratos/${k}/ativo`, { quem: 'financeiro', corpo: {} });
  await pedir(`/painel/contratos/${k}/ativo`, { quem: 'financeiro', corpo: {} });
  assert.equal(cobs().length, 2, 'reativar refaz a cobrança em aberto');

  const sexta = '2030-01-04', sabado = '2030-01-05', mapa = agenda(db, [sexta, sabado]);
  assert.ok(mapa.has(`${v}|${sexta}`) && !mapa.has(`${v}|${sabado}`));
  await pedir('/painel/fretes/novo', { quem: 'operacao', corpo: { cliente_id: cliente, origem: 'A', destino: 'B', valor: '100', veiculo_id: v, data_coleta: sabado } });
  assert.ok(agenda(db, [sabado]).has(`${v}|${sabado}`));
  assert.ok((await pedir(`/painel/agenda?dia=${sabado}`, { quem: 'operacao' })).texto.includes('Livre'));
});

test('parcelas respeitam o fim do mês e a planilha neutraliza fórmulas', async () => {
  await pedir('/painel/financeiro/novo?tipo=pagar', { quem: 'financeiro', corpo: { descricao: '=1+1', categoria: 'Aluguel', valor: '10', vencimento: '2027-01-31', repetir: '3' } });
  assert.deepEqual(db.prepare("SELECT vencimento v FROM lancamentos WHERE categoria='Aluguel' ORDER BY id").all().map((x) => x.v), ['2027-01-31', '2027-02-28', '2027-03-31']);
  assert.ok((await pedir('/painel/financeiro/exportar.csv?tipo=pagar', { quem: 'financeiro' })).texto.includes(`"'=1+1 (1/3)"`));
});

test('desativar pessoa encerra o acesso e tentativas de senha são limitadas', async () => {
  const id = um("SELECT id FROM usuarios WHERE papel='operacao'").id;
  await pedir(`/painel/usuarios/${id}/ativo`, { quem: 'admin', corpo: {} });
  assert.equal((await pedir('/painel', { quem: 'operacao' })).local, '/entrar');
  let r; for (let i = 0; i < 6; i++) r = await pedir('/entrar', { corpo: { email: 'admin@x.com', senha: 'errada' } });
  assert.equal(r.status, 429);
});
