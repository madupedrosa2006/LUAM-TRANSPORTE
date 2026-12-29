import { Router } from 'express';
import { html, reais, dataBR, dataHoraBR, hoje, somarDias, somarMeses, diaNoMes, dataValida, mesValido, nomeMes, agora, lerFormulario, ErroDeFormulario } from '../util.js';
import { inserir, atualizar } from '../db.js';
import * as S from '../seguranca.js';
import * as R from '../regras.js';
import { campo, campos, caixaErro, etiqueta, vazio, situacao, graficoFluxo } from '../componentes.js';
import { zapLink } from './site.js';

const PAPEIS = { admin: 'Administração', financeiro: 'Financeiro', operacao: 'Operação' };
const OPERA = ['admin', 'operacao'], FINANCAS = ['admin', 'financeiro'], TODOS = ['admin', 'financeiro', 'operacao'], ADMIN = ['admin'];
const MENU = [
  ['/painel', 'Visão geral', TODOS], ['/painel/cotacoes', 'Cotações', OPERA], ['/painel/fretes', 'Fretes', TODOS],
  ['/painel/agenda', 'Agenda', OPERA], ['/painel/contratos', 'Contratos', FINANCAS],
  ['/painel/financeiro', 'Financeiro', FINANCAS], ['/painel/relatorios', 'Relatórios', FINANCAS],
  ['/painel/clientes', 'Clientes', TODOS], ['/painel/motoristas', 'Motoristas', OPERA], ['/painel/veiculos', 'Veículos', OPERA],
  ['/painel/empresa', 'Dados do site', ADMIN], ['/painel/usuarios', 'Equipe', ADMIN], ['/painel/historico', 'Histórico', ADMIN],
];

const CADASTROS = {
  clientes: {
    plural: 'Clientes', singular: 'cliente', titulo: 'nome', papeis: TODOS,
    campos: {
      nome: { rotulo: 'Nome ou razão social', obrigatorio: true }, documento: { rotulo: 'CPF ou CNPJ', max: 20 },
      telefone: { rotulo: 'Telefone', tipo: 'tel', max: 30 }, email: { rotulo: 'E-mail', tipo: 'email' },
      cidade: { rotulo: 'Cidade e estado' }, observacoes: { rotulo: 'Observações', tipo: 'textarea', largo: true },
    },
    colunas: [['Nome', 'nome'], ['CPF ou CNPJ', 'documento'], ['Telefone', 'telefone'], ['Cidade', 'cidade']],
  },
  motoristas: {
    plural: 'Motoristas', singular: 'motorista', titulo: 'nome', papeis: OPERA, validade: 'cnh_validade',
    campos: {
      nome: { rotulo: 'Nome', obrigatorio: true }, telefone: { rotulo: 'Telefone', tipo: 'tel', max: 30 },
      cnh: { rotulo: 'Número da CNH', max: 20 }, categoria: { rotulo: 'Categoria', max: 5 },
      cnh_validade: { rotulo: 'Validade da CNH', tipo: 'date' },
    },
    colunas: [['Nome', 'nome'], ['Telefone', 'telefone'], ['Categoria', 'categoria'], ['Validade da CNH', 'cnh_validade']],
  },
  veiculos: {
    plural: 'Veículos', singular: 'veículo', titulo: 'placa', papeis: OPERA, validade: 'licenciamento_validade',
    campos: {
      placa: { rotulo: 'Placa', obrigatorio: true, max: 8 }, modelo: { rotulo: 'Modelo' }, tipo: { rotulo: 'Tipo', dica: 'Truck, carreta, van' },
      capacidade_kg: { rotulo: 'Capacidade em kg', tipo: 'numero' }, licenciamento_validade: { rotulo: 'Validade do licenciamento', tipo: 'date' },
    },
    colunas: [['Placa', 'placa'], ['Modelo', 'modelo'], ['Tipo', 'tipo'], ['Licenciamento', 'licenciamento_validade']],
  },
};

const esqueleto = (titulo, corpo) => html`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${titulo} | LUAM</title><link rel="icon" href="/icone.png"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/painel.css"><script src="/painel.js" defer></script></head>${corpo}</html>`;

export function rotasPainel(db, { cookieSeguro }) {
  const r = Router();
  const cookie = { httpOnly: true, sameSite: 'lax', secure: cookieSeguro, path: '/' };
  const porConta = S.limitador(5, 15 * 60 * 1000), porIp = S.limitador(30, 15 * 60 * 1000);
  const todos = (sql, ...p) => db.prepare(sql).all(...p);
  const um = (sql, ...p) => db.prepare(sql).get(...p);

  // ---------- Entrada ----------
  const telaEntrar = (erro, email = '') => esqueleto('Entrar', html`<body class="entrada"><main><img src="/logo.webp" alt="LUAM Transportes" width="900" height="297">
    <h1>Área da empresa</h1><form method="post" action="/entrar">${caixaErro(erro)}
    ${campo('email', { rotulo: 'E-mail', tipo: 'email', obrigatorio: true, auto: 'username' }, email)}
    ${campo('senha', { rotulo: 'Senha', tipo: 'password', obrigatorio: true, auto: 'current-password' })}
    <button class="botao">Entrar</button></form><p><a href="/">Voltar ao site</a></p></main></body>`).toString();
  r.get('/entrar', (req, res) => (S.lerSessao(db, S.lerCookie(req, 'sessao')) ? res.redirect('/painel') : res.send(telaEntrar())));
  r.post('/entrar', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().slice(0, 200), senha = String(req.body?.senha ?? '').slice(0, 200);
    const chave = `${req.ip}|${email.toLowerCase()}`;
    if (!porIp.permitido(req.ip) || !porConta.permitido(chave)) return res.status(429).send(telaEntrar('Muitas tentativas. Aguarde 15 minutos e tente de novo.', email));
    const u = await S.autenticar(db, email, senha);
    if (!u) return res.status(401).send(telaEntrar('E-mail ou senha incorretos.', email));
    porConta.limpar(chave);
    res.cookie('sessao', S.criarSessao(db, u.id), { ...cookie, maxAge: 12 * 3600 * 1000 });
    res.redirect(303, '/painel');
  });

  // ---------- Proteção de tudo em /painel ----------
  r.use('/painel', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const u = S.lerSessao(db, S.lerCookie(req, 'sessao'));
    if (!u) return res.redirect(303, '/entrar');
    if (req.method === 'POST' && req.body?._csrf !== u.csrf) return next(negado('A página ficou aberta por muito tempo. Volte, atualize e tente de novo.'));
    req.u = u;
    let aviso = '';
    try { aviso = decodeURIComponent(S.lerCookie(req, 'aviso') ?? ''); } catch { /* cookie inválido */ }
    if (aviso && req.method === 'GET') res.clearCookie('aviso', cookie);
    res.painel = (titulo, corpo, { acao, codigo = 200 } = {}) => {
      const c = req.baseUrl + req.path;
      res.status(codigo).send(esqueleto(titulo, html`<body><a class="pular" href="#conteudo">Ir para o conteúdo</a><div class="app">
        <aside><a class="marca" href="/painel"><img src="/logo.webp" alt="LUAM Transportes" width="900" height="297"></a>
        <details class="menu" open><summary>Menu</summary><nav aria-label="Sistema">${MENU.filter((m) => m[2].includes(u.papel)).map(([h, t]) => {
          const atual = h === '/painel' ? /^\/painel\/?$/.test(c) : c.startsWith(h);
          return html`<a href="${h}" ${atual ? html`aria-current="page"` : ''}>${t}</a>`;
        })}</nav>
        <div class="quem"><strong>${u.nome}</strong><span>${PAPEIS[u.papel]}</span><a href="/painel/senha">Trocar senha</a><a href="/">Ver site</a>
        <form method="post" action="/painel/sair">${csrf(req)}<button class="link">Sair</button></form></div></details></aside>
        <main id="conteudo"><header class="cabeca"><h1>${titulo}</h1>${acao ?? ''}</header>${aviso ? html`<p class="alerta ok" role="status">${aviso}</p>` : ''}${corpo}</main></div></body>`).toString());
    };
    res.voltar = (url, msg) => { if (msg) res.cookie('aviso', msg, { ...cookie, maxAge: 60000 }); res.redirect(303, url); };
    next();
  });
  const negado = (m) => Object.assign(new Error(m), { status: 403 });
  const so = (papeis) => (req, res, next) => next(papeis.includes(req.u.papel) ? undefined : negado('Seu acesso não inclui esta área. Fale com a administração.'));
  const csrf = (req) => html`<input type="hidden" name="_csrf" value="${req.u.csrf}">`;
  const log = (req, acao) => S.registrar(db, req.u.id, acao);
  /** Executa a ação; se o formulário tiver erro, chama aoErrar com a mensagem. */
  const tentar = (fn, aoErrar) => {
    try { return fn(); } catch (e) { if (e instanceof ErroDeFormulario) return aoErrar(e.message); throw e; }
  };
  const achar = (tabela) => (req, res, next) => {
    req.item = /^\d+$/.test(req.params.id) ? um(`SELECT * FROM ${tabela} WHERE id=?`, req.params.id) : undefined;
    next(req.item ? undefined : 'route');
  };
  const formulario = (req, acao, defs, valores, { erro, botao = 'Salvar', extra } = {}) => html`<form class="cartao grade-campos" method="post" action="${acao}">${csrf(req)}
    ${caixaErro(erro)}${campos(defs, valores)}${extra ?? ''}<div class="largo envio"><button class="botao">${botao}</button></div></form>`;
  const botaoPost = (req, url, texto, { classe = 'botao leve', confirmar } = {}) => html`<form method="post" action="${url}" ${confirmar ? html`data-confirmar="${confirmar}"` : ''}>${csrf(req)}<button class="${classe}">${texto}</button></form>`;
  const tabela = (cab, linhas) => html`<div class="cartao rolar"><table><thead><tr>${cab.map((c) => html`<th class="${c.startsWith('#') ? 'n' : ''}">${c.replace('#', '')}</th>`)}</tr></thead><tbody>${linhas}</tbody></table></div>`;
  const filtros = (base, opcoes, atual) => html`<nav class="filtros" aria-label="Filtro">${opcoes.map(([k, t]) => html`<a href="${base}${k}" ${k === atual ? html`aria-current="true"` : ''}>${t}</a>`)}</nav>`;
  const limitado = (l, n) => (l.length === n ? html`<p class="dica">Mostrando os ${n} mais recentes. Use os filtros para ver outros.</p>` : '');

  r.post('/painel/sair', (req, res) => {
    db.prepare('DELETE FROM sessoes WHERE token_hash=?').run(req.u.token_hash);
    res.clearCookie('sessao', cookie); res.redirect(303, '/entrar');
  });

  // ---------- Visão geral ----------
  r.get('/painel', (req, res) => {
    const fin = FINANCAS.includes(req.u.papel), op = OPERA.includes(req.u.papel);
    const n = um(`SELECT (SELECT count(*) FROM cotacoes WHERE status='nova') novas,
      (SELECT count(*) FROM fretes WHERE status IN ('coletado','em_transito')) rodando,
      (SELECT count(*) FROM fretes WHERE status='agendado') agendados,
      (SELECT count(*) FROM fretes WHERE status NOT IN ('entregue','cancelado') AND previsao_entrega < ?) atrasados`, hoje());
    const f = fin && R.resumoFinanceiro(db);
    const limite = somarDias(hoje(), 30);
    const docs = op ? todos(`SELECT 'motoristas' t, id, nome, 'CNH' doc, cnh_validade v FROM motoristas WHERE ativo=1 AND cnh_validade<=@l
      UNION ALL SELECT 'veiculos', id, placa, 'Licenciamento', licenciamento_validade FROM veiculos WHERE ativo=1 AND licenciamento_validade<=@l ORDER BY v`, { l: limite }) : [];
    const contas = fin ? todos('SELECT * FROM lancamentos WHERE pago_em IS NULL AND vencimento<=? ORDER BY vencimento LIMIT 8', somarDias(hoje(), 7)) : [];
    const num = (rot, v, href, nota, alerta) => html`<a class="numero" href="${href}"><span>${rot}</span><strong>${v}</strong>${nota ? html`<em class="${alerta ? 'ruim' : ''}">${nota}</em>` : ''}</a>`;
    res.painel('Visão geral', html`
      ${f ? html`<section class="numeros">
        ${num('A receber', reais(f.a_receber), '/painel/financeiro?tipo=receber', f.receber_vencido ? `${reais(f.receber_vencido)} vencidos` : 'Nada vencido', f.receber_vencido)}
        ${num('A pagar', reais(f.a_pagar), '/painel/financeiro?tipo=pagar', f.pagar_vencido ? `${reais(f.pagar_vencido)} vencidos` : 'Nada vencido', f.pagar_vencido)}
        ${num('Saldo deste mês', reais(f.recebido_mes - f.pago_mes), '/painel/relatorios', `${reais(f.recebido_mes)} recebidos, ${reais(f.pago_mes)} pagos`)}</section>` : ''}
      <section class="numeros">
        ${op ? num('Cotações novas', n.novas, '/painel/cotacoes?status=nova') : ''}
        ${num('Fretes agendados', n.agendados, '/painel/fretes?status=agendado')}
        ${num('Na estrada', n.rodando, '/painel/fretes?status=andamento', n.atrasados ? `${n.atrasados} com entrega atrasada` : '', n.atrasados)}</section>
      ${f ? html`<section class="cartao"><h2>Entradas e saídas por mês</h2>${graficoFluxo(R.fluxoMensal(db, hoje().slice(0, 7)))}</section>` : ''}
      <div class="colunas">
      ${fin ? html`<section class="cartao"><h2>Contas até ${dataBR(somarDias(hoje(), 7))}</h2>${contas.length ? html`<ul class="lista">${contas.map((l) => html`<li><a href="/painel/financeiro/${l.id}">${l.descricao}</a><span>${l.tipo === 'receber' ? 'Receber' : 'Pagar'} ${reais(l.valor)}</span><small>${dataBR(l.vencimento)}</small>${situacao(l)}</li>`)}</ul>` : html`<p>Nenhuma conta vence nos próximos 7 dias.</p>`}</section>` : ''}
      ${op ? html`<section class="cartao"><h2>Documentos a renovar</h2>${docs.length ? html`<ul class="lista">${docs.map((d) => html`<li><a href="/painel/${d.t}/${d.id}">${d.nome}</a><span>${d.doc}</span><small>${dataBR(d.v)}</small>${d.v < hoje() ? etiqueta('atraso', 'Vencido') : etiqueta('atencao', 'Vence em breve')}</li>`)}</ul>` : html`<p>Nenhum documento vence nos próximos 30 dias.</p>`}</section>` : ''}</div>`);
  });

  // ---------- Cadastros ----------
  for (const [nome, cad] of Object.entries(CADASTROS)) {
    const base = '/painel/' + nome;
    const ler = (corpo) => {
      const d = lerFormulario(corpo, cad.campos);
      if (d.placa) d.placa = d.placa.toUpperCase().replace(/[^A-Z0-9]/g, '');
      return d;
    };
    const salvar = (fn) => { try { return fn(); } catch (e) { if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') throw new ErroDeFormulario('Já existe um cadastro com esta placa.'); throw e; } };
    r.use(base, so(cad.papeis));
    r.get(base, (req, res) => {
      const ativo = req.query.inativos ? 0 : 1;
      const itens = todos(`SELECT * FROM ${nome} WHERE ativo=? ORDER BY ${cad.titulo} COLLATE NOCASE`, ativo);
      res.painel(cad.plural, html`${filtros(base, [['', 'Ativos'], ['?inativos=1', 'Inativos']], ativo ? '' : '?inativos=1')}
        ${itens.length ? tabela(cad.colunas.map((c) => c[0]), itens.map((i) => html`<tr>${cad.colunas.map(([, k], x) => {
          const v = k === cad.validade ? html`${dataBR(i[k])} ${i[k] && i[k] < hoje() ? etiqueta('atraso', 'Vencido') : ''}` : i[k];
          return html`<td>${x ? v : html`<a href="${base}/${i.id}">${v}</a>`}</td>`;
        })}</tr>`)) : vazio(ativo ? `Nenhum ${cad.singular} cadastrado.` : `Nenhum ${cad.singular} inativo.`, ativo ? html`<a class="botao" href="${base}/novo">Cadastrar ${cad.singular}</a>` : '')}`,
      { acao: html`<a class="botao" href="${base}/novo">Cadastrar ${cad.singular}</a>` });
    });
    const tela = (req, res, v, erro) => res.painel(req.item ? req.item[cad.titulo] : `Cadastrar ${cad.singular}`,
      html`${formulario(req, req.item ? `${base}/${req.item.id}` : `${base}/novo`, cad.campos, v, { erro })}
      ${req.item ? html`<div class="acoes">${botaoPost(req, `${base}/${req.item.id}/ativo`, req.item.ativo ? 'Desativar cadastro' : 'Reativar cadastro')}</div>` : ''}`, { codigo: erro ? 422 : 200 });
    r.get(base + '/novo', (req, res) => tela(req, res, {}));
    r.post(base + '/novo', (req, res) => tentar(() => {
      const d = ler(req.body); salvar(() => inserir(db, nome, d));
      log(req, `Cadastrou ${cad.singular} ${d[cad.titulo]}`); res.voltar(base, 'Cadastro salvo.');
    }, (e) => tela(req, res, req.body, e)));
    r.get(base + '/:id', achar(nome), (req, res) => tela(req, res, req.item));
    r.post(base + '/:id', achar(nome), (req, res) => tentar(() => {
      const d = ler(req.body); salvar(() => atualizar(db, nome, req.item.id, d));
      log(req, `Alterou ${cad.singular} ${d[cad.titulo]}`); res.voltar(base, 'Cadastro salvo.');
    }, (e) => tela(req, res, req.body, e)));
    r.post(base + '/:id/ativo', achar(nome), (req, res) => {
      atualizar(db, nome, req.item.id, { ativo: req.item.ativo ? 0 : 1 });
      log(req, `${req.item.ativo ? 'Desativou' : 'Reativou'} ${cad.singular} ${req.item[cad.titulo]}`);
      res.voltar(base, req.item.ativo ? 'Cadastro desativado.' : 'Cadastro reativado.');
    });
  }

  // ---------- Cotações ----------
  r.use('/painel/cotacoes', so(OPERA));
  r.get('/painel/cotacoes', (req, res) => {
    const st = Object.hasOwn(R.STATUS_COTACAO, req.query.status ?? '') ? req.query.status : '';
    const itens = todos('SELECT * FROM cotacoes WHERE (@st=\'\' OR status=@st) ORDER BY id DESC LIMIT 200', { st });
    res.painel('Cotações', html`${filtros('/painel/cotacoes?status=', [['', 'Todas'], ...Object.entries(R.STATUS_COTACAO)], st)}
      ${itens.length ? tabela(['Pedido', 'Tipo', 'Trajeto', 'Recebido em', '#Valor', 'Situação'], itens.map((c) => html`<tr><td><a href="/painel/cotacoes/${c.id}">${c.empresa || c.nome}</a></td><td>${R.TIPOS_COTACAO[c.tipo]}</td><td>${c.origem}${c.destino ? ` → ${c.destino}` : ''}</td><td>${dataHoraBR(c.criado_em)}</td><td class="n">${c.valor == null ? '' : reais(c.valor)}</td><td>${etiqueta(c.status, R.STATUS_COTACAO[c.status])}</td></tr>`)) : vazio('Nenhuma cotação aqui. Os pedidos feitos no site aparecem nesta lista.')}${limitado(itens, 200)}`);
  });
  const RESPOSTA = {
    status: { rotulo: 'Situação', tipo: 'select', obrigatorio: true, semVazio: true, opcoes: Object.entries(R.STATUS_COTACAO) },
    valor: { rotulo: 'Valor proposto', tipo: 'dinheiro' },
  };
  const telaCotacao = (req, res, v, erro) => {
    const c = req.item;
    const linha = (k, x) => (x ? html`<div><dt>${k}</dt><dd>${x}</dd></div>` : '');
    res.painel(`Cotação de ${c.empresa || c.nome}`, html`<div class="colunas"><section class="cartao"><h2>${R.TIPOS_COTACAO[c.tipo]}</h2><dl class="dados">
      ${linha('Origem', c.origem)}${linha('Destino', c.destino)}${linha('Item', c.carga)}${linha('Peso', c.peso_kg && `${c.peso_kg.toLocaleString('pt-BR')} kg`)}${linha('Data desejada', [dataBR(c.data_coleta), c.periodo].filter(Boolean).join(', '))}${linha('Acesso', c.acesso)}${linha('Ajuda para carregar', c.ajudantes)}
      ${linha('Nome', c.nome)}${linha('Empresa', c.empresa)}${linha('Mensagem', c.mensagem)}${linha('Recebida em', dataHoraBR(c.criado_em))}
      ${linha('Telefone', c.telefone && html`${c.telefone} <a href="${zapLink(c.telefone)}" target="_blank" rel="noopener">Abrir no WhatsApp</a>`)}
      ${linha('E-mail', c.email && html`<a href="mailto:${c.email}">${c.email}</a>`)}</dl></section>
      <div>${formulario(req, `/painel/cotacoes/${c.id}`, RESPOSTA, v, { erro })}
      ${c.frete_id ? html`<p><a class="botao" href="/painel/fretes/${c.frete_id}">Ver frete criado</a></p>` : c.tipo === 'empresa' ? '' : html`<p><a class="botao" href="/painel/fretes/novo?cotacao=${c.id}">Transformar em frete</a></p>`}</div></div>`, { codigo: erro ? 422 : 200 });
  };
  r.get('/painel/cotacoes/:id', achar('cotacoes'), (req, res) => telaCotacao(req, res, req.item));
  r.post('/painel/cotacoes/:id', achar('cotacoes'), (req, res) => tentar(() => {
    atualizar(db, 'cotacoes', req.item.id, lerFormulario(req.body, RESPOSTA));
    log(req, `Atualizou a cotação de ${req.item.nome}`); res.voltar('/painel/cotacoes', 'Cotação atualizada.');
  }, (e) => telaCotacao(req, res, req.body, e)));

  // ---------- Fretes ----------
  /** Lista ativos e também o item já escolhido, mesmo que tenha sido desativado depois. */
  const opcoes = (tab, rot, atual) => todos(`SELECT id, ${rot} r FROM ${tab} WHERE ativo=1 OR id=? ORDER BY r COLLATE NOCASE`, atual ?? 0).map((x) => [x.id, x.r]);
  const VEICULO = "placa || coalesce(' ' || modelo, '')";
  const camposFrete = (atual = {}, cot) => ({
    cliente_id: { rotulo: 'Cliente', tipo: 'select', obrigatorio: true, largo: true, opcoes: [...(cot ? [['novo', `Cadastrar ${cot.empresa || cot.nome} como novo cliente`]] : []), ...opcoes('clientes', 'nome', atual.cliente_id)] },
    origem: { rotulo: 'Origem', obrigatorio: true }, destino: { rotulo: 'Destino', obrigatorio: true },
    carga: { rotulo: 'Carga', max: 2000 }, peso_kg: { rotulo: 'Peso em kg', tipo: 'numero' },
    motorista_id: { rotulo: 'Motorista', tipo: 'select', vazio: 'A definir', opcoes: opcoes('motoristas', 'nome', atual.motorista_id) },
    veiculo_id: { rotulo: 'Veículo', tipo: 'select', vazio: 'A definir', opcoes: opcoes('veiculos', VEICULO, atual.veiculo_id) },
    data_coleta: { rotulo: 'Data da coleta', tipo: 'date' }, previsao_entrega: { rotulo: 'Previsão de entrega', tipo: 'date' },
    valor: { rotulo: 'Valor do frete', tipo: 'dinheiro', obrigatorio: true },
    vencimento: { rotulo: 'Vencimento da cobrança', tipo: 'date', dica: 'Se ficar vazio, 30 dias a partir de hoje' },
    observacoes: { rotulo: 'Observações internas', tipo: 'textarea', largo: true },
  });
  const lerFrete = (corpo, defs) => {
    const { vencimento, ...d } = lerFormulario(corpo, defs);
    if (d.data_coleta && d.previsao_entrega && d.previsao_entrega < d.data_coleta) throw new ErroDeFormulario('A previsão de entrega não pode ser antes da coleta.');
    return { d, vencimento };
  };
  r.get('/painel/fretes', (req, res) => {
    const op = [['', 'Todos'], ['andamento', 'Na estrada'], ...Object.entries(R.STATUS_FRETE).filter(([k]) => !['coletado', 'em_transito'].includes(k))];
    const st = op.some(([k]) => k === req.query.status) ? req.query.status : '';
    const busca = String(req.query.q ?? '').trim().slice(0, 80);
    const itens = todos(`SELECT f.*, c.nome cliente FROM fretes f JOIN clientes c ON c.id=f.cliente_id
      WHERE (@st='' OR f.status=@st OR (@st='andamento' AND f.status IN ('coletado','em_transito')))
      AND (@q='' OR instr(lower(f.codigo||' '||c.nome||' '||f.origem||' '||f.destino), lower(@q))) ORDER BY f.id DESC LIMIT 200`, { st, q: busca });
    res.painel('Fretes', html`${filtros('/painel/fretes?status=', op, st)}
      <form class="busca" role="search"><input type="hidden" name="status" value="${st}"><label for="q">Buscar por código, cliente ou cidade</label><div><input id="q" name="q" value="${busca}"><button class="botao leve">Buscar</button></div></form>
      ${itens.length ? tabela(['Código', 'Cliente', 'Trajeto', 'Entrega', '#Valor', 'Situação'], itens.map((f) => html`<tr><td><a href="/painel/fretes/${f.id}">${f.codigo}</a></td><td>${f.cliente}</td><td>${f.origem} → ${f.destino}</td><td>${dataBR(f.previsao_entrega)} ${f.previsao_entrega < hoje() && f.previsao_entrega && !['entregue', 'cancelado'].includes(f.status) ? etiqueta('atraso', 'Atrasado') : ''}</td><td class="n">${reais(f.valor)}</td><td>${etiqueta(f.status, R.STATUS_FRETE[f.status])}</td></tr>`)) : vazio('Nenhum frete encontrado.')}${limitado(itens, 200)}`,
    { acao: OPERA.includes(req.u.papel) ? html`<a class="botao" href="/painel/fretes/novo">Criar frete</a>` : '' });
  });
  const cotacaoDe = (id) => (/^\d+$/.test(id ?? '') ? um('SELECT * FROM cotacoes WHERE id=? AND frete_id IS NULL', id) : undefined);
  const telaNovoFrete = (req, res, v, cot, erro) => res.painel('Criar frete', formulario(req, '/painel/fretes/novo', camposFrete({}, cot), v,
    { erro, botao: 'Criar frete', extra: cot ? html`<input type="hidden" name="cotacao" value="${cot.id}">` : '' }), { codigo: erro ? 422 : 200 });
  r.get('/painel/fretes/novo', so(OPERA), (req, res) => {
    const c = cotacaoDe(req.query.cotacao);
    const cliente = c?.email && um('SELECT id FROM clientes WHERE ativo=1 AND lower(email)=lower(?)', c.email);
    telaNovoFrete(req, res, c ? { origem: c.origem, destino: c.destino, carga: c.carga, peso_kg: c.peso_kg, data_coleta: c.data_coleta, valor: c.valor, observacoes: [c.periodo && `Horário: ${c.periodo}`, c.acesso && `Acesso: ${c.acesso}`, c.ajudantes && `Ajuda para carregar: ${c.ajudantes}`, c.mensagem].filter(Boolean).join('\n'), cliente_id: cliente?.id ?? 'novo' } : {}, c);
  });
  r.post('/painel/fretes/novo', so(OPERA), (req, res) => {
    const cot = cotacaoDe(req.body.cotacao);
    tentar(() => {
      if (req.body.cotacao && !cot) throw new ErroDeFormulario('Esta cotação já virou frete.');
      const { d, vencimento } = lerFrete(req.body, camposFrete({}, cot));
      const f = db.transaction(() => {
        if (d.cliente_id === 'novo') d.cliente_id = inserir(db, 'clientes', { nome: cot.empresa || cot.nome, email: cot.email, telefone: cot.telefone, observacoes: cot.empresa ? `Contato: ${cot.nome}` : null });
        return R.criarFrete(db, d, { vencimento, cotacaoId: cot?.id });
      })();
      log(req, `Criou o frete ${f.codigo}`);
      res.voltar(`/painel/fretes/${f.id}`, `Frete criado. Envie o código ${f.codigo} ao cliente para o rastreio.${R.avisoDeConflito(db, f.id)}`);
    }, (e) => telaNovoFrete(req, res, req.body, cot, e));
  });

  const DESPESA = {
    categoria: { rotulo: 'Despesa', tipo: 'select', obrigatorio: true, opcoes: R.CATEGORIAS.pagar.map((c) => [c, c]) },
    valor: { rotulo: 'Valor', tipo: 'dinheiro', obrigatorio: true, positivo: true },
    vencimento: { rotulo: 'Data ou vencimento', tipo: 'date', obrigatorio: true },
    fornecedor: { rotulo: 'Fornecedor' },
    pago: { rotulo: 'Situação', tipo: 'select', obrigatorio: true, semVazio: true, opcoes: [['sim', 'Já paga'], ['nao', 'Ainda vai ser paga']] },
  };
  const camposStatus = (f) => ({
    status: { rotulo: 'Nova situação', tipo: 'select', obrigatorio: true, opcoes: R.proximosStatus(f.status).map((s) => [s, R.STATUS_FRETE[s]]) },
    local: { rotulo: 'Local' }, descricao: { rotulo: 'Aviso para o cliente', largo: true, dica: 'Aparece no rastreio público' },
  });
  const telaFrete = (req, res, { erroStatus, erroDespesa } = {}) => {
    const f = req.item, op = OPERA.includes(req.u.papel), fin = FINANCAS.includes(req.u.papel);
    const n = um(`SELECT c.nome cliente, m.nome motorista, v.placa FROM fretes f JOIN clientes c ON c.id=f.cliente_id
      LEFT JOIN motoristas m ON m.id=f.motorista_id LEFT JOIN veiculos v ON v.id=f.veiculo_id WHERE f.id=?`, f.id);
    const ev = todos('SELECT * FROM frete_eventos WHERE frete_id=? ORDER BY id DESC', f.id);
    const lanc = todos('SELECT * FROM lancamentos WHERE frete_id=? ORDER BY id', f.id);
    const desp = lanc.filter((l) => l.tipo === 'pagar'), rec = lanc.filter((l) => l.tipo === 'receber');
    const soma = (l) => l.reduce((a, x) => a + x.valor, 0);
    const linha = (k, x) => html`<div><dt>${k}</dt><dd>${x || 'A definir'}</dd></div>`;
    const item = (l) => html`<li>${fin ? html`<a href="/painel/financeiro/${l.id}">${l.categoria}</a>` : html`<b>${l.categoria}</b>`}<span>${reais(l.valor)}</span><small>${dataBR(l.vencimento)}</small>${situacao(l)}</li>`;
    res.painel(`Frete ${f.codigo}`, html`<p class="trajeto">${f.origem} → ${f.destino} ${etiqueta(f.status, R.STATUS_FRETE[f.status])}</p>
    <div class="colunas"><div>
      <section class="cartao"><h2>Dados</h2><dl class="dados">${linha('Cliente', n.cliente)}${linha('Motorista', n.motorista)}${linha('Veículo', n.placa)}${linha('Carga', f.carga)}${linha('Peso', f.peso_kg && `${f.peso_kg.toLocaleString('pt-BR')} kg`)}${linha('Coleta', dataBR(f.data_coleta))}${linha('Previsão de entrega', dataBR(f.previsao_entrega))}${linha('Valor', reais(f.valor))}${f.observacoes ? linha('Observações', f.observacoes) : ''}</dl>
      <p><a href="/rastreio?codigo=${f.codigo}">Ver como o cliente vê</a></p></section>
      <section class="cartao"><h2>Resultado do frete</h2>${rec.length + desp.length ? html`<ul class="lista">${[...(fin ? rec : []), ...desp].map(item)}</ul>` : html`<p>Nada lançado.</p>`}
        <p class="total">Despesas <strong>${reais(soma(desp))}</strong></p>${fin ? html`<p class="total">Resultado previsto <strong>${reais(soma(rec) - soma(desp))}</strong></p>` : ''}</section></div>
    <div>${op && R.proximosStatus(f.status).length ? html`<section><h2>Atualizar situação</h2>${formulario(req, `/painel/fretes/${f.id}/status`, camposStatus(f), erroStatus ? req.body : {}, { erro: erroStatus, botao: 'Atualizar' })}</section>` : ''}
      ${f.status !== 'cancelado' ? html`<section><h2>Lançar despesa</h2>${formulario(req, `/painel/fretes/${f.id}/despesa`, DESPESA, erroDespesa ? req.body : { vencimento: hoje() }, { erro: erroDespesa, botao: 'Lançar despesa' })}</section>` : ''}
      <section class="cartao"><h2>Histórico do transporte</h2><ol class="lista">${ev.map((e) => html`<li><b>${R.STATUS_FRETE[e.status]}</b><span>${[e.local, e.descricao].filter(Boolean).join('. ')}</span><small>${dataHoraBR(e.criado_em)}</small></li>`)}</ol></section></div></div>`,
    { acao: op && f.status !== 'cancelado' ? html`<a class="botao leve" href="/painel/fretes/${f.id}/editar">Editar</a>` : '', codigo: erroStatus || erroDespesa ? 422 : 200 });
  };
  r.get('/painel/fretes/:id', achar('fretes'), (req, res) => telaFrete(req, res));
  r.post('/painel/fretes/:id/status', so(OPERA), achar('fretes'), (req, res) => tentar(() => {
    const d = lerFormulario(req.body, camposStatus(req.item)); R.mudarStatus(db, req.item.id, d);
    log(req, `Frete ${req.item.codigo}: ${R.STATUS_FRETE[d.status]}`); res.voltar(`/painel/fretes/${req.item.id}`, 'Situação atualizada. O rastreio já mostra a mudança.');
  }, (erroStatus) => telaFrete(req, res, { erroStatus })));
  r.post('/painel/fretes/:id/despesa', achar('fretes'), (req, res) => tentar(() => {
    const f = req.item;
    if (f.status === 'cancelado') throw new ErroDeFormulario('Este frete foi cancelado.');
    const { pago, ...d } = lerFormulario(req.body, DESPESA);
    if (pago === 'sim' && d.vencimento > hoje()) throw new ErroDeFormulario('Uma despesa já paga não pode ter data futura.');
    inserir(db, 'lancamentos', { ...d, tipo: 'pagar', descricao: `${d.categoria}, frete ${f.codigo}`, pago_em: pago === 'sim' ? d.vencimento : null, frete_id: f.id, veiculo_id: f.veiculo_id, criado_em: agora() });
    log(req, `Lançou ${d.categoria} de ${reais(d.valor)} no frete ${f.codigo}`); res.voltar(`/painel/fretes/${f.id}`, 'Despesa lançada no financeiro.');
  }, (erroDespesa) => telaFrete(req, res, { erroDespesa })));
  const telaEditarFrete = (req, res, v, erro) => res.painel(`Editar ${req.item.codigo}`, formulario(req, `/painel/fretes/${req.item.id}/editar`, camposFrete(req.item), v, { erro }), { codigo: erro ? 422 : 200 });
  r.get('/painel/fretes/:id/editar', so(OPERA), achar('fretes'), (req, res) => telaEditarFrete(req, res, { ...req.item, vencimento: R.cobrancaDoFrete(db, req.item.id)?.vencimento }));
  r.post('/painel/fretes/:id/editar', so(OPERA), achar('fretes'), (req, res) => tentar(() => {
    const { d, vencimento } = lerFrete(req.body, camposFrete(req.item)); R.editarFrete(db, req.item.id, d, { vencimento });
    log(req, `Alterou o frete ${req.item.codigo}`); res.voltar(`/painel/fretes/${req.item.id}`, 'Frete atualizado.' + R.avisoDeConflito(db, req.item.id));
  }, (e) => telaEditarFrete(req, res, req.body, e)));

  // ---------- Agenda ----------
  const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  r.get('/painel/agenda', so(OPERA), (req, res) => {
    const ref = dataValida(req.query.dia ?? '') ? req.query.dia : hoje();
    const semana = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
    const seg = somarDias(ref, -((semana(ref) + 6) % 7));
    const dias = Array.from({ length: 7 }, (_, i) => somarDias(seg, i));
    const mapa = R.agenda(db, dias);
    const veiculos = todos('SELECT id, placa, modelo FROM veiculos WHERE ativo=1 ORDER BY placa');
    const pedidos = todos("SELECT id, nome, empresa, tipo, data_coleta FROM cotacoes WHERE status IN ('nova','respondida') AND data_coleta BETWEEN ? AND ? ORDER BY id", dias[0], dias[6]);
    const fds = (d) => ([0, 6].includes(semana(d)) ? 'fds' : '');
    const item = (i) => (i.tipo === 'frete' ? html`<a class="ocupado" href="/painel/fretes/${i.id}">${i.nome}<small>${i.origem} → ${i.destino}</small></a>` : html`<span class="contrato">${i.nome}<small>Contrato</small></span>`);
    const linha = (rot, v) => html`<tr><th scope="row">${rot}</th>${dias.map((d) => { const x = mapa.get(`${v}|${d}`); return html`<td class="${fds(d)}">${x ? x.map(item) : v ? html`<span class="livre">Livre</span>` : ''}</td>`; })}</tr>`;
    const livres = (d) => veiculos.filter((v) => !mapa.has(`${v.id}|${d}`)).length;
    res.painel('Agenda', html`<nav class="filtros" aria-label="Semana"><a href="?dia=${somarDias(seg, -7)}">Semana anterior</a><a href="/painel/agenda">Esta semana</a><a href="?dia=${somarDias(seg, 7)}">Próxima semana</a></nav>
      ${veiculos.length ? html`<p class="somas"><span>Livres no sábado, ${dataBR(dias[5])}: <strong>${livres(dias[5])} de ${veiculos.length}</strong></span><span>Livres no domingo, ${dataBR(dias[6])}: <strong>${livres(dias[6])} de ${veiculos.length}</strong></span></p>` : ''}
      ${veiculos.length ? html`<div class="cartao rolar"><table class="agenda"><thead><tr><th>Caminhão</th>${dias.map((d) => html`<th class="${fds(d)}" ${d === hoje() ? html`aria-current="date"` : ''}>${SEMANA[semana(d)]} ${dataBR(d).slice(0, 5)}</th>`)}</tr></thead><tbody>
        ${veiculos.map((v) => linha(html`${v.placa}<small>${v.modelo}</small>`, v.id))}
        ${dias.some((d) => mapa.has(`0|${d}`)) ? linha('Sem caminhão definido', 0) : ''}
        ${pedidos.length ? html`<tr><th scope="row">Pedidos do site<small>Aguardando resposta ou aceite</small></th>${dias.map((d) => html`<td class="${fds(d)}">${pedidos.filter((p) => p.data_coleta === d).map((p) => html`<a class="pedido" href="/painel/cotacoes/${p.id}">${p.empresa || p.nome}<small>${R.TIPOS_COTACAO[p.tipo]}</small></a>`)}</td>`)}</tr>` : ''}
      </tbody></table></div>` : vazio('Cadastre os caminhões para ver a agenda.', html`<a class="botao" href="/painel/veiculos/novo">Cadastrar veículo</a>`)}`,
    { acao: html`<a class="botao" href="/painel/fretes/novo">Criar frete</a>` });
  });

  // ---------- Contratos ----------
  r.use('/painel/contratos', so(FINANCAS));
  const camposContrato = (atual = {}) => ({
    cliente_id: { rotulo: 'Empresa contratante', tipo: 'select', obrigatorio: true, opcoes: opcoes('clientes', 'nome', atual.cliente_id) },
    descricao: { rotulo: 'Nome do contrato', obrigatorio: true, dica: 'Aparece na cobrança' },
    valor_mensal: { rotulo: 'Valor fixo por mês', tipo: 'dinheiro', positivo: true, dica: 'Deixe vazio se a empresa paga por entrega. Nesse caso, lance os fretes ou receitas.' },
    dia_vencimento: { rotulo: 'Dia do vencimento', tipo: 'numero', obrigatorio: true, dica: 'De 1 a 31' },
    inicio: { rotulo: 'Início', tipo: 'date', obrigatorio: true }, fim: { rotulo: 'Fim', tipo: 'date' },
    dias: { rotulo: 'Dias em que os caminhões trabalham', tipo: 'select', obrigatorio: true, semVazio: true, largo: true, opcoes: R.DIAS_CONTRATO },
    observacoes: { rotulo: 'Observações', tipo: 'textarea', largo: true },
  });
  r.get('/painel/contratos', (req, res) => {
    const ativo = req.query.inativos ? 0 : 1;
    const itens = todos(`SELECT k.*, c.nome, (SELECT count(*) FROM contrato_veiculos WHERE contrato_id=k.id) n FROM contratos k JOIN clientes c ON c.id=k.cliente_id WHERE k.ativo=? ORDER BY c.nome COLLATE NOCASE`, ativo);
    const novo = html`<a class="botao" href="/painel/contratos/novo">Cadastrar contrato</a>`;
    res.painel('Contratos', html`${filtros('/painel/contratos', [['', 'Ativos'], ['?inativos=1', 'Encerrados']], ativo ? '' : '?inativos=1')}
      ${itens.length ? tabela(['Contrato', 'Empresa', '#Caminhões', '#Valor por mês', 'Fim'], itens.map((k) => html`<tr><td><a href="/painel/contratos/${k.id}">${k.descricao}</a></td><td>${k.nome}</td><td class="n">${k.n}</td><td class="n">${k.valor_mensal ? reais(k.valor_mensal) : 'Por entrega'}</td><td>${k.fim ? html`${dataBR(k.fim)} ${k.fim < hoje() ? etiqueta('atraso', 'Terminou') : ''}` : 'Sem data'}</td></tr>`)) : vazio(ativo ? 'Nenhum contrato cadastrado. Cadastre as empresas que usam os seus caminhões para ocupar a agenda e gerar a cobrança do mês.' : 'Nenhum contrato encerrado.', ativo ? novo : '')}`, { acao: novo });
  });
  const telaContrato = (req, res, v, marcados, erro) => {
    const k = req.item, u = `/painel/contratos/${k?.id ?? 'novo'}`;
    const vs = todos('SELECT id, placa, modelo FROM veiculos WHERE ativo=1 OR id IN (SELECT veiculo_id FROM contrato_veiculos WHERE contrato_id=?) ORDER BY placa', k?.id ?? 0);
    res.painel(k ? k.descricao : 'Cadastrar contrato', html`${formulario(req, u, camposContrato(k), v, { erro, extra: html`<fieldset class="largo marcar"><legend>Caminhões deste contrato</legend>${vs.length ? vs.map((x) => html`<label><input type="checkbox" name="v_${x.id}" value="1" ${marcados.includes(x.id) ? html`checked` : ''}> ${x.placa} ${x.modelo}</label>`) : html`<p class="dica">Nenhum veículo cadastrado.</p>`}</fieldset>` })}
      ${k ? html`<div class="acoes">${botaoPost(req, u + '/ativo', k.ativo ? 'Encerrar contrato' : 'Reativar contrato', k.ativo ? { confirmar: 'Encerrar este contrato? As cobranças em aberto deste mês em diante serão removidas.' } : {})}</div>` : ''}`, { codigo: erro ? 422 : 200 });
  };
  const veiculosDe = (corpo) => todos('SELECT id FROM veiculos').map((v) => v.id).filter((id) => corpo[`v_${id}`]);
  const gravarContrato = (req, res) => tentar(() => {
    const d = lerFormulario(req.body, camposContrato(req.item));
    if (d.dia_vencimento < 1 || d.dia_vencimento > 31) throw new ErroDeFormulario('Dia do vencimento: use de 1 a 31.');
    R.salvarContrato(db, req.item?.id, d, veiculosDe(req.body));
    log(req, `Salvou o contrato ${d.descricao}`); res.voltar('/painel/contratos', d.valor_mensal ? 'Contrato salvo. As cobranças deste mês e do próximo já estão no financeiro.' : 'Contrato salvo.');
  }, (e) => telaContrato(req, res, req.body, veiculosDe(req.body), e));
  r.get('/painel/contratos/novo', (req, res) => telaContrato(req, res, { inicio: hoje() }, []));
  r.post('/painel/contratos/novo', gravarContrato);
  r.get('/painel/contratos/:id', achar('contratos'), (req, res) => telaContrato(req, res, req.item, todos('SELECT veiculo_id id FROM contrato_veiculos WHERE contrato_id=?', req.item.id).map((x) => x.id)));
  r.post('/painel/contratos/:id', achar('contratos'), gravarContrato);
  r.post('/painel/contratos/:id/ativo', achar('contratos'), (req, res) => {
    R.alternarContrato(db, req.item.id, req.item.ativo ? 0 : 1);
    log(req, `${req.item.ativo ? 'Encerrou' : 'Reativou'} o contrato ${req.item.descricao}`); res.voltar('/painel/contratos', req.item.ativo ? 'Contrato encerrado.' : 'Contrato reativado.');
  });

  // ---------- Financeiro ----------
  r.use('/painel/financeiro', so(FINANCAS));
  const filtroLanc = (q) => {
    const tipo = ['receber', 'pagar'].includes(q.tipo) ? q.tipo : '';
    const sit = ['aberto', 'vencido', 'pago', 'todos'].includes(q.situacao) ? q.situacao : 'aberto';
    const mes = mesValido(q.mes) ? q.mes : '';
    const itens = todos(`SELECT l.*, c.nome cliente, f.codigo FROM lancamentos l LEFT JOIN clientes c ON c.id=l.cliente_id LEFT JOIN fretes f ON f.id=l.frete_id
      WHERE (@tipo='' OR l.tipo=@tipo)
      AND (@sit='todos' OR (@sit='pago' AND pago_em IS NOT NULL) OR (@sit='aberto' AND pago_em IS NULL) OR (@sit='vencido' AND pago_em IS NULL AND vencimento<@h))
      AND (@mes='' OR substr(CASE WHEN @sit='pago' THEN pago_em ELSE vencimento END,1,7)=@mes)
      ORDER BY CASE WHEN @sit='pago' THEN pago_em END DESC, vencimento, l.id`, { tipo, sit, mes, h: hoje() });
    return { tipo, sit, mes, itens };
  };
  r.get('/painel/financeiro', (req, res) => {
    const { tipo, sit, mes, itens } = filtroLanc(req.query);
    const total = (t) => itens.filter((l) => l.tipo === t).reduce((a, l) => a + l.valor, 0);
    const F = (n, rot, ops, v) => html`<div class="campo"><label for="f-${n}">${rot}</label><select id="f-${n}" name="${n}">${ops.map(([k, t]) => html`<option value="${k}" ${k === v ? html`selected` : ''}>${t}</option>`)}</select></div>`;
    const visiveis = itens.slice(0, 300);
    res.painel('Financeiro', html`<form class="filtro-linha">
      ${F('tipo', 'Tipo', [['', 'Receber e pagar'], ['receber', 'A receber'], ['pagar', 'A pagar']], tipo)}
      ${F('situacao', 'Situação', [['aberto', 'Em aberto'], ['vencido', 'Vencidos'], ['pago', 'Pagos e recebidos'], ['todos', 'Todos']], sit)}
      <div class="campo"><label for="f-mes">Mês</label><input id="f-mes" type="month" name="mes" value="${mes}"></div>
      <button class="botao leve">Filtrar</button><a class="botao leve" href="/painel/financeiro/exportar.csv?tipo=${tipo}&situacao=${sit}&mes=${mes}">Baixar planilha</a></form>
      <p class="somas">${tipo !== 'pagar' ? html`<span>Receber <strong>${reais(total('receber'))}</strong></span>` : ''}${tipo !== 'receber' ? html`<span>Pagar <strong>${reais(total('pagar'))}</strong></span>` : ''}</p>
      ${itens.length ? tabela(['Vencimento', 'Descrição', 'Categoria', 'Cliente ou fornecedor', '#Valor', 'Situação', ''], visiveis.map((l) => html`<tr><td>${dataBR(l.vencimento)}</td><td><a href="/painel/financeiro/${l.id}">${l.descricao}</a></td><td>${l.categoria}</td><td>${l.cliente ?? l.fornecedor}</td><td class="n">${l.tipo === 'pagar' ? '− ' : ''}${reais(l.valor)}</td><td>${situacao(l)}</td><td>${l.pago_em ? '' : botaoPost(req, `/painel/financeiro/${l.id}/pagar`, l.tipo === 'receber' ? 'Receber hoje' : 'Pagar hoje', { classe: 'botao leve mini' })}</td></tr>`)) : vazio('Nenhum lançamento com esses filtros.')}
      ${itens.length > 300 ? html`<p class="dica">Mostrando 300 de ${itens.length}. As somas e a planilha incluem todos.</p>` : ''}`,
    { acao: html`<div class="acoes"><a class="botao leve" href="/painel/financeiro/novo?tipo=pagar">Nova despesa</a><a class="botao" href="/painel/financeiro/novo?tipo=receber">Nova receita</a></div>` });
  });
  r.get('/painel/financeiro/exportar.csv', (req, res) => {
    // O apóstrofo impede que o Excel execute como fórmula um texto digitado por terceiros.
    const cel = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
    const linhas = filtroLanc(req.query).itens.map((l) => [l.tipo === 'receber' ? 'Receita' : 'Despesa', l.descricao, l.categoria, l.cliente ?? l.fornecedor, l.codigo, dataBR(l.vencimento), dataBR(l.pago_em), (l.valor / 100).toFixed(2).replace('.', ',')]);
    res.attachment(`financeiro-${hoje()}.csv`).type('text/csv; charset=utf-8')
      .send('\ufeff' + [['Tipo', 'Descrição', 'Categoria', 'Cliente ou fornecedor', 'Frete', 'Vencimento', 'Pago em', 'Valor'], ...linhas].map((l) => l.map(cel).join(';')).join('\r\n'));
  });
  const camposLanc = (tipo, atual = {}, novo) => ({
    descricao: { rotulo: 'Descrição', obrigatorio: true, largo: true },
    categoria: { rotulo: 'Categoria', tipo: 'select', obrigatorio: true, opcoes: R.CATEGORIAS[tipo].map((c) => [c, c]) },
    valor: { rotulo: novo ? 'Valor de cada parcela' : 'Valor', tipo: 'dinheiro', obrigatorio: true, positivo: true },
    vencimento: { rotulo: novo ? 'Primeiro vencimento' : 'Vencimento', tipo: 'date', obrigatorio: true },
    ...(novo ? { repetir: { rotulo: 'Repetir por quantos meses', tipo: 'numero', dica: 'Para aluguel, salários ou parcelas. Vazio cria um só.' } } : {}),
    ...(tipo === 'receber' ? { cliente_id: { rotulo: 'Cliente', tipo: 'select', opcoes: opcoes('clientes', 'nome', atual.cliente_id) } } : { fornecedor: { rotulo: 'Fornecedor' } }),
    veiculo_id: { rotulo: 'Veículo', tipo: 'select', opcoes: opcoes('veiculos', VEICULO, atual.veiculo_id) },
  });
  const telaNovoLanc = (req, res, tipo, v, erro) => res.painel(tipo === 'receber' ? 'Nova receita' : 'Nova despesa',
    formulario(req, `/painel/financeiro/novo?tipo=${tipo}`, camposLanc(tipo, {}, true), v, { erro }), { codigo: erro ? 422 : 200 });
  const tipoDe = (req) => (req.query.tipo === 'receber' ? 'receber' : 'pagar');
  r.get('/painel/financeiro/novo', (req, res) => telaNovoLanc(req, res, tipoDe(req), { vencimento: hoje() }));
  r.post('/painel/financeiro/novo', (req, res) => {
    const tipo = tipoDe(req);
    tentar(() => {
      const { repetir, ...d } = lerFormulario(req.body, camposLanc(tipo, {}, true));
      const n = repetir ?? 1;
      if (n < 1 || n > 60) throw new ErroDeFormulario('Repetir por quantos meses: use de 1 a 60.');
      db.transaction(() => {
        for (let i = 0; i < n; i++) {
          inserir(db, 'lancamentos', { ...d, tipo, vencimento: diaNoMes(somarMeses(d.vencimento.slice(0, 7), i), Number(d.vencimento.slice(8))), descricao: n > 1 ? `${d.descricao} (${i + 1}/${n})` : d.descricao, criado_em: agora() });
        }
        log(req, `Lançou ${tipo === 'receber' ? 'receita' : 'despesa'} ${d.descricao}, ${n}x ${reais(d.valor)}`);
      })();
      res.voltar(`/painel/financeiro?tipo=${tipo}`, n > 1 ? `${n} lançamentos criados.` : 'Lançamento criado.');
    }, (e) => telaNovoLanc(req, res, tipo, req.body, e));
  });
  const camposDe = (l) => {
    const c = camposLanc(l.tipo, l);
    return l.cobranca_frete ? { vencimento: c.vencimento } : c;
  };
  const PAGAMENTO = { pago_em: { rotulo: 'Data do pagamento', tipo: 'date', obrigatorio: true } };
  const telaLanc = (req, res, { v = req.item, erro, erroPg } = {}) => {
    const l = req.item, u = `/painel/financeiro/${l.id}`;
    const frete = l.frete_id && um('SELECT codigo FROM fretes WHERE id=?', l.frete_id);
    res.painel(l.descricao, html`<p class="trajeto">${reais(l.valor)} ${situacao(l)}</p>${frete ? html`<p><a href="/painel/fretes/${l.frete_id}">Abrir frete ${frete.codigo}</a></p>` : ''}
      ${l.pago_em ? html`<div class="cartao"><p>Para alterar este lançamento, desfaça primeiro o ${l.tipo === 'receber' ? 'recebimento' : 'pagamento'}.</p>${botaoPost(req, u + '/desfazer', l.tipo === 'receber' ? 'Desfazer recebimento' : 'Desfazer pagamento')}</div>`
        : html`<div class="colunas"><section><h2>Dados</h2>${l.cobranca_frete ? html`<p class="dica">O valor e o cliente vêm do frete.</p>` : ''}${formulario(req, u, camposDe(l), v, { erro })}
          ${l.cobranca_frete ? '' : botaoPost(req, u + '/excluir', 'Excluir lançamento', { classe: 'link perigo', confirmar: 'Excluir este lançamento? Não dá para desfazer.' })}</section>
          <section><h2>${l.tipo === 'receber' ? 'Registrar recebimento' : 'Registrar pagamento'}</h2>${formulario(req, u + '/pagar', PAGAMENTO, { pago_em: hoje() }, { erro: erroPg, botao: l.tipo === 'receber' ? 'Marcar como recebido' : 'Marcar como pago' })}</section></div>`}`, { codigo: erro || erroPg ? 422 : 200 });
  };
  const L = '/painel/financeiro/:id', lanc = achar('lancamentos');
  const emAberto = (req) => { if (req.item.pago_em) throw new ErroDeFormulario('Este lançamento já foi pago.'); };
  r.get(L, lanc, (req, res) => telaLanc(req, res));
  r.post(L, lanc, (req, res) => tentar(() => {
    emAberto(req); atualizar(db, 'lancamentos', req.item.id, lerFormulario(req.body, camposDe(req.item)));
    log(req, `Alterou o lançamento ${req.item.descricao}`); res.voltar('/painel/financeiro', 'Lançamento atualizado.');
  }, (erro) => telaLanc(req, res, { v: req.body, erro })));
  r.post(L + '/pagar', lanc, (req, res) => tentar(() => {
    emAberto(req);
    const { pago_em } = lerFormulario({ pago_em: hoje(), ...req.body }, PAGAMENTO);
    if (pago_em > hoje()) throw new ErroDeFormulario('A data do pagamento não pode ser no futuro.');
    atualizar(db, 'lancamentos', req.item.id, { pago_em });
    log(req, `Marcou como ${req.item.tipo === 'receber' ? 'recebido' : 'pago'}: ${req.item.descricao}, ${reais(req.item.valor)}`);
    res.voltar('/painel/financeiro', `${req.item.descricao}: ${req.item.tipo === 'receber' ? 'recebimento' : 'pagamento'} registrado.`);
  }, (erroPg) => telaLanc(req, res, { erroPg })));
  r.post(L + '/desfazer', lanc, (req, res) => {
    atualizar(db, 'lancamentos', req.item.id, { pago_em: null });
    log(req, `Desfez o pagamento: ${req.item.descricao}, ${reais(req.item.valor)}`); res.voltar(`/painel/financeiro/${req.item.id}`, 'Pagamento desfeito.');
  });
  r.post(L + '/excluir', lanc, (req, res) => tentar(() => {
    emAberto(req);
    if (req.item.cobranca_frete) throw new ErroDeFormulario('Esta cobrança pertence a um frete. Cancele o frete para removê-la.');
    db.prepare('DELETE FROM lancamentos WHERE id=?').run(req.item.id);
    log(req, `Excluiu o lançamento ${req.item.descricao}, ${reais(req.item.valor)}`); res.voltar('/painel/financeiro', 'Lançamento excluído.');
  }, (erro) => telaLanc(req, res, { erro })));

  // ---------- Relatórios ----------
  r.get('/painel/relatorios', so(FINANCAS), (req, res) => {
    const mes = mesValido(req.query.mes) ? req.query.mes : hoje().slice(0, 7);
    const d = R.relatorioDoMes(db, mes), fluxo = R.fluxoMensal(db, mes), m = fluxo.at(-1);
    const bloco = (t, tipo, total) => html`<section class="cartao"><h2>${t}</h2><table><tbody>${d.categorias.filter((c) => c.tipo === tipo).map((c) => html`<tr><td>${c.categoria}</td><td class="n">${reais(c.total)}</td></tr>`)}</tbody><tfoot><tr><th>Total</th><td class="n">${reais(total)}</td></tr></tfoot></table></section>`;
    res.painel(`Relatório de ${nomeMes(mes)}`, html`<form class="filtro-linha"><div class="campo"><label for="mes">Mês</label><input id="mes" type="month" name="mes" value="${mes}"></div><button class="botao leve">Ver mês</button></form>
      <p class="trajeto">Resultado: ${reais(m.entradas - m.saidas)}</p><p class="dica">Considera o que foi recebido e pago de fato no mês.</p>
      <div class="colunas">${bloco('Receitas', 'receber', m.entradas)}${bloco('Despesas', 'pagar', m.saidas)}</div>
      <section class="cartao"><h2>Seis meses até ${nomeMes(mes)}</h2>${graficoFluxo(fluxo)}</section>
      <div class="colunas"><section class="cartao rolar"><h2>Por veículo</h2>${d.veiculos.length ? html`<table><thead><tr><th>Veículo</th><th class="n">Entradas</th><th class="n">Saídas</th><th class="n">Resultado</th></tr></thead><tbody>${d.veiculos.map((v) => html`<tr><td>${v.placa} ${v.modelo}</td><td class="n">${reais(v.entradas)}</td><td class="n">${reais(v.saidas)}</td><td class="n">${reais(v.entradas - v.saidas)}</td></tr>`)}</tbody></table>` : html`<p>Nenhum valor ligado a veículos neste mês.</p>`}</section>
      <section class="cartao"><h2>Clientes que mais pagaram</h2>${d.clientes.length ? html`<table><tbody>${d.clientes.map((c) => html`<tr><td>${c.nome}</td><td class="n">${reais(c.total)}</td></tr>`)}</tbody></table>` : html`<p>Nenhum recebimento de clientes neste mês.</p>`}</section></div>`);
  });

  // ---------- Administração ----------
  const EMPRESA = {
    nome: { rotulo: 'Nome no site', obrigatorio: true }, cnpj: { rotulo: 'CNPJ', max: 20 },
    telefone: { rotulo: 'Telefone', tipo: 'tel', max: 30 }, whatsapp: { rotulo: 'WhatsApp', tipo: 'tel', max: 30, dica: 'Com DDD' },
    email: { rotulo: 'E-mail', tipo: 'email' }, endereco: { rotulo: 'Endereço' },
    chamada: { rotulo: 'Frase principal', obrigatorio: true, largo: true, max: 90 },
    apresentacao: { rotulo: 'Texto de apresentação', tipo: 'textarea', obrigatorio: true, largo: true, max: 300 },
    servicos: { rotulo: 'Serviços', tipo: 'textarea', largo: true, linhas: 6, dica: 'Um por linha, no formato "Nome: descrição". A seção só aparece no site quando houver algum.' },
  };
  const telaEmpresa = (req, res, v, erro) => res.painel('Dados do site', formulario(req, '/painel/empresa', EMPRESA, v, { erro }), { codigo: erro ? 422 : 200 });
  r.use('/painel/empresa', so(ADMIN));
  r.get('/painel/empresa', (req, res) => telaEmpresa(req, res, R.lerConfig(db)));
  r.post('/painel/empresa', (req, res) => tentar(() => {
    const d = lerFormulario(req.body, EMPRESA);
    const q = db.prepare('INSERT INTO config VALUES (?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor');
    db.transaction(() => Object.entries(d).forEach(([k, v]) => q.run(k, v ?? '')))();
    log(req, 'Alterou os dados do site'); res.voltar('/painel/empresa', 'Dados salvos. O site já foi atualizado.');
  }, (e) => telaEmpresa(req, res, req.body, e)));

  const validarSenha = (s) => { if ((s ?? '').length < S.SENHA_MINIMA) throw new ErroDeFormulario(`A senha precisa ter pelo menos ${S.SENHA_MINIMA} caracteres.`); if (s.length > 200) throw new ErroDeFormulario('A senha é longa demais.'); return s; };
  const usuario = (novo) => ({
    nome: { rotulo: 'Nome', obrigatorio: true }, email: { rotulo: 'E-mail', tipo: 'email', obrigatorio: true },
    papel: { rotulo: 'Acesso', tipo: 'select', obrigatorio: true, opcoes: Object.entries(PAPEIS), dica: 'Operação não vê o financeiro. Só a administração gerencia a equipe.' },
    senha: { rotulo: novo ? 'Senha inicial' : 'Nova senha', tipo: 'password', obrigatorio: novo, auto: 'new-password', dica: novo ? `Mínimo de ${S.SENHA_MINIMA} caracteres` : 'Deixe vazio para manter a atual' },
  });
  r.use('/painel/usuarios', so(ADMIN));
  r.get('/painel/usuarios', (req, res) => res.painel('Equipe', tabela(['Nome', 'E-mail', 'Acesso', 'Situação'], todos('SELECT * FROM usuarios ORDER BY nome').map((u) => html`<tr><td><a href="/painel/usuarios/${u.id}">${u.nome}</a></td><td>${u.email}</td><td>${PAPEIS[u.papel]}</td><td>${u.ativo ? etiqueta('ok', 'Ativo') : etiqueta('aberto', 'Desativado')}</td></tr>`)),
    { acao: html`<a class="botao" href="/painel/usuarios/novo">Adicionar pessoa</a>` }));
  const telaUsuario = (req, res, v, erro) => res.painel(req.item ? req.item.nome : 'Adicionar pessoa', html`${formulario(req, `/painel/usuarios/${req.item?.id ?? 'novo'}`, usuario(!req.item), { ...v, senha: '' }, { erro })}
    ${req.item && req.item.id !== req.u.id ? botaoPost(req, `/painel/usuarios/${req.item.id}/ativo`, req.item.ativo ? 'Desativar acesso' : 'Reativar acesso') : ''}`, { codigo: erro ? 422 : 200 });
  const tentarAsync = async (fn, aoErrar) => {
    try { return await fn(); } catch (e) {
      if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return aoErrar('Já existe uma pessoa com este e-mail.');
      if (e instanceof ErroDeFormulario) return aoErrar(e.message); throw e;
    }
  };
  r.get('/painel/usuarios/novo', (req, res) => telaUsuario(req, res, {}));
  r.post('/painel/usuarios/novo', (req, res) => tentarAsync(async () => {
    const { senha, ...d } = lerFormulario({ ...req.body, senha: 'x' }, usuario(true));
    inserir(db, 'usuarios', { ...d, senha_hash: await S.hashSenha(validarSenha(req.body.senha)), criado_em: agora() });
    log(req, `Adicionou ${d.nome} à equipe`); res.voltar('/painel/usuarios', 'Pessoa adicionada.');
  }, (e) => telaUsuario(req, res, req.body, e)));
  r.get('/painel/usuarios/:id', achar('usuarios'), (req, res) => telaUsuario(req, res, req.item));
  r.post('/painel/usuarios/:id', achar('usuarios'), (req, res) => tentarAsync(async () => {
    const { senha, ...d } = lerFormulario({ ...req.body, senha: '' }, usuario(false));
    if (req.item.id === req.u.id && d.papel !== 'admin') throw new ErroDeFormulario('Você não pode tirar o seu próprio acesso de administração.');
    if (req.body.senha) d.senha_hash = await S.hashSenha(validarSenha(req.body.senha));
    atualizar(db, 'usuarios', req.item.id, d);
    if (d.senha_hash) db.prepare('DELETE FROM sessoes WHERE usuario_id=? AND token_hash<>?').run(req.item.id, req.u.token_hash);
    log(req, `Alterou o acesso de ${d.nome}`); res.voltar('/painel/usuarios', 'Acesso atualizado.');
  }, (e) => telaUsuario(req, res, req.body, e)));
  r.post('/painel/usuarios/:id/ativo', achar('usuarios'), (req, res, next) => {
    if (req.item.id === req.u.id) return next(negado('Você não pode desativar o seu próprio acesso.'));
    atualizar(db, 'usuarios', req.item.id, { ativo: req.item.ativo ? 0 : 1 });
    db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(req.item.id);
    log(req, `${req.item.ativo ? 'Desativou' : 'Reativou'} o acesso de ${req.item.nome}`); res.voltar('/painel/usuarios', 'Acesso atualizado.');
  });

  r.get('/painel/historico', so(ADMIN), (req, res) => {
    const itens = todos('SELECT h.*, u.nome FROM historico h LEFT JOIN usuarios u ON u.id=h.usuario_id ORDER BY h.id DESC LIMIT 300');
    res.painel('Histórico', itens.length ? tabela(['Quando', 'Quem', 'O que fez'], itens.map((h) => html`<tr><td>${dataHoraBR(h.criado_em)}</td><td>${h.nome}</td><td>${h.acao}</td></tr>`)) : vazio('O que a equipe fizer no sistema aparece aqui.'));
  });

  const SENHA = {
    atual: { rotulo: 'Senha atual', tipo: 'password', obrigatorio: true, auto: 'current-password' },
    nova: { rotulo: 'Nova senha', tipo: 'password', obrigatorio: true, auto: 'new-password', dica: `Mínimo de ${S.SENHA_MINIMA} caracteres` },
  };
  const telaSenha = (req, res, erro) => res.painel('Trocar senha', formulario(req, '/painel/senha', SENHA, {}, { erro, botao: 'Trocar senha' }), { codigo: erro ? 422 : 200 });
  r.get('/painel/senha', (req, res) => telaSenha(req, res));
  r.post('/painel/senha', (req, res) => tentarAsync(async () => {
    const nova = validarSenha(req.body.nova);
    if (!porConta.permitido('senha' + req.u.id)) throw new ErroDeFormulario('Muitas tentativas. Aguarde 15 minutos.');
    if (!(await S.autenticar(db, req.u.email, String(req.body.atual ?? '')))) throw new ErroDeFormulario('A senha atual não confere.');
    atualizar(db, 'usuarios', req.u.id, { senha_hash: await S.hashSenha(nova) });
    db.prepare('DELETE FROM sessoes WHERE usuario_id=? AND token_hash<>?').run(req.u.id, req.u.token_hash);
    log(req, 'Trocou a própria senha'); res.voltar('/painel', 'Senha trocada.');
  }, (e) => telaSenha(req, res, e)));
  return r;
}
