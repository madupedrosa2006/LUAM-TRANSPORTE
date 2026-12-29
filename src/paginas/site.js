import { Router } from 'express';
import { html, lerFormulario, ErroDeFormulario, agora, dataBR, dataHoraBR } from '../util.js';
import { inserir } from '../db.js';
import { limitador } from '../seguranca.js';
import { lerConfig, STATUS_FRETE, TIPOS_COTACAO } from '../regras.js';
import { campos, caixaErro } from '../componentes.js';

const COTACAO = {
  tipo: { rotulo: 'Do que você precisa', tipo: 'select', obrigatorio: true, semVazio: true, largo: true, opcoes: Object.entries(TIPOS_COTACAO) },
  origem: { rotulo: 'De onde sai', obrigatorio: true, dica: 'Bairro e cidade' },
  destino: { rotulo: 'Para onde vai', dica: 'Bairro e cidade. Necessário para frete e mudança' },
  carga: { rotulo: 'O que vai ser levado', tipo: 'textarea', obrigatorio: true, largo: true, dica: 'Por exemplo: geladeira, cama de casal e 15 caixas' },
  data_coleta: { rotulo: 'Data desejada', tipo: 'date' },
  periodo: { rotulo: 'Melhor horário', tipo: 'select', vazio: 'Qualquer horário', opcoes: [['Manhã', 'Manhã'], ['Tarde', 'Tarde']] },
  acesso: { rotulo: 'Andar, escada ou elevador', dica: 'Nos dois endereços, se souber' },
  ajudantes: { rotulo: 'Precisa de ajuda para carregar', tipo: 'select', vazio: 'Ainda não sei', opcoes: [['Sim', 'Sim'], ['Não', 'Não']] },
  nome: { rotulo: 'Seu nome', obrigatorio: true, auto: 'name' },
  empresa: { rotulo: 'Empresa', auto: 'organization' },
  telefone: { rotulo: 'Telefone ou WhatsApp', tipo: 'tel', max: 30, auto: 'tel', dica: 'Informe o telefone ou o e-mail' },
  email: { rotulo: 'E-mail', tipo: 'email', auto: 'email' },
  mensagem: { rotulo: 'Algo mais que precisamos saber', tipo: 'textarea', largo: true },
};

const foneLink = (f) => 'tel:' + f.replace(/[^\d+]/g, '');
export const zapLink = (f) => { const d = f.replace(/\D/g, ''); return 'https://wa.me/' + (d.length <= 11 ? '55' + d : d); };

export function layoutSite(cfg, titulo, corpo) {
  const contato = cfg.telefone || cfg.whatsapp || cfg.email || cfg.endereco;
  return html`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${titulo ? `${titulo} | ${cfg.nome}` : cfg.nome}</title><meta name="description" content="${cfg.apresentacao}">
<meta name="theme-color" content="#00143c"><link rel="icon" href="/icone.png"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/site.css"></head><body>
<a class="pular" href="#conteudo">Ir para o conteúdo</a>
<header class="topo"><div class="faixa"><a class="marca" href="/"><img src="/logo.webp" alt="${cfg.nome}, página inicial" width="900" height="297"></a>
<nav aria-label="Principal"><a href="/#cotacao">Cotação</a><a href="/rastreio">Rastreio</a>${contato ? html`<a href="#contato">Contato</a>` : ''}</nav></div></header>
<main id="conteudo">${corpo}</main>
<footer><div class="faixa rodape">
  <div><strong>${cfg.nome}</strong>${cfg.cnpj ? html`<p>CNPJ ${cfg.cnpj}</p>` : ''}</div>
  ${contato ? html`<address id="contato">
    ${cfg.telefone ? html`<a href="${foneLink(cfg.telefone)}">${cfg.telefone}</a>` : ''}
    ${cfg.whatsapp ? html`<a href="${zapLink(cfg.whatsapp)}" rel="noopener">WhatsApp ${cfg.whatsapp}</a>` : ''}
    ${cfg.email ? html`<a href="mailto:${cfg.email}">${cfg.email}</a>` : ''}
    ${cfg.endereco ? html`<span>${cfg.endereco}</span>` : ''}</address>` : ''}
  <div class="links"><a href="/privacidade">Privacidade</a><a href="/entrar">Área da empresa</a></div>
</div></footer></body></html>`;
}

const formRastreio = (codigo = '') => html`<form class="rastrear" action="/rastreio" method="get">
  <label for="codigo">Código de rastreio</label>
  <div><input id="codigo" name="codigo" value="${codigo}" placeholder="LT-XXXXXXXX" required maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false"><button>Rastrear</button></div></form>`;

const formCotacao = (valores, erro) => html`<form class="grade-campos" method="post" action="/cotacao">
  ${caixaErro(erro)}${campos(COTACAO, valores)}
  <div class="isca" aria-hidden="true"><label>Não preencha<input name="site" tabindex="-1" autocomplete="off"></label></div>
  <div class="largo envio"><button class="botao">Pedir cotação</button><p class="dica">Usamos seus dados só para responder a este pedido. <a href="/privacidade">Saiba mais</a></p></div></form>`;

// A mesma estrada em "L" do logo: asfalto, bordas laranja e faixa tracejada.
const CURVA = 'M500 -60 L352 190 C262 342 330 372 470 372 L900 372';
const ESTRADA = html`<svg class="via" viewBox="0 0 800 460" preserveAspectRatio="xMinYMid slice" aria-hidden="true">
  <path class="v-borda" d="${CURVA}"/><path class="v-vao" d="${CURVA}"/><path class="v-asfalto" d="${CURVA}"/><path class="v-faixa" d="${CURVA}"/></svg>`;

function inicio(cfg, valores, erro) {
  const servicos = cfg.servicos.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const i = l.indexOf(':'); return i < 0 ? [l, ''] : [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  });
  return layoutSite(cfg, '', html`
  <section class="abertura"><div class="faixa">
    <div class="dizer"><h1>${cfg.chamada}</h1><p>${cfg.apresentacao}</p><a class="botao" href="#cotacao">Pedir cotação</a></div>
    ${ESTRADA}
    ${formRastreio()}
  </div></section>
  ${servicos.length ? html`<section class="faixa bloco"><h2>O que fazemos</h2><dl class="servicos">${servicos.map(([t, d]) => html`<div><dt>${t}</dt><dd>${d}</dd></div>`)}</dl></section>` : ''}
  <section class="faixa bloco dupla" id="cotacao">
    <div><h2>Peça sua cotação</h2><p>Quanto mais detalhes, mais certo sai o valor.</p>
      <ol class="rota"><li><strong>Você envia o pedido</strong>Ele chega direto para a nossa equipe.</li><li><strong>Nós respondemos com o valor</strong>Pelo telefone ou e-mail que você informar.</li><li><strong>Você acompanha a entrega</strong>Com o código de rastreio, aqui no site.</li></ol></div>
    ${formCotacao(valores, erro)}
  </section>`);
}

export function rotasSite(db) {
  const r = Router();
  const limite = limitador(6, 60 * 60 * 1000);
  const limiteRastreio = limitador(60, 10 * 60 * 1000);

  r.get('/', (req, res) => res.send(inicio(lerConfig(db)).toString()));
  r.get('/cotacao', (req, res) => res.redirect('/#cotacao'));
  r.post('/cotacao', (req, res) => {
    const cfg = lerConfig(db);
    try {
      if (req.body?.site) return res.redirect(303, '/cotacao/recebida'); // robô caiu na isca
      const d = lerFormulario(req.body, COTACAO);
      if (['frete', 'mudanca'].includes(d.tipo) && !d.destino) throw new ErroDeFormulario('Informe para onde vai o frete ou a mudança.');
      if (!d.telefone && !d.email) throw new ErroDeFormulario('Informe um telefone ou um e-mail para respondermos.');
      if (!limite.permitido(req.ip)) throw new ErroDeFormulario('Recebemos muitos pedidos seguidos. Tente de novo em uma hora.');
      inserir(db, 'cotacoes', { ...d, criado_em: agora() });
      res.redirect(303, '/cotacao/recebida');
    } catch (e) {
      if (!(e instanceof ErroDeFormulario)) throw e;
      res.status(422).send(layoutSite(cfg, 'Cotação', html`<section class="faixa bloco estreita"><h1>Peça sua cotação</h1>${formCotacao(req.body, e.message)}</section>`).toString());
    }
  });
  r.get('/cotacao/recebida', (req, res) => res.send(layoutSite(lerConfig(db), 'Pedido recebido',
    html`<section class="faixa bloco estreita"><h1>Pedido recebido</h1><p>Nossa equipe vai analisar e responder pelo contato que você informou.</p><p><a class="botao" href="/">Voltar ao início</a></p></section>`).toString()));

  r.get('/rastreio', (req, res) => {
    const cfg = lerConfig(db);
    const bruto = typeof req.query.codigo === 'string' ? req.query.codigo : '';
    let codigo = bruto.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
    if (codigo) codigo = 'LT-' + codigo.replace(/^LT/, '');
    let corpo = '', status = 200;
    if (codigo && !limiteRastreio.permitido(req.ip)) {
      status = 429; corpo = caixaErro('Muitas consultas seguidas. Aguarde alguns minutos e tente de novo.');
    } else if (codigo) {
      // Só o necessário para acompanhar: nada de cliente, valor ou motorista.
      const f = db.prepare('SELECT id, codigo, origem, destino, status, previsao_entrega FROM fretes WHERE codigo=?').get(codigo);
      if (!f) { status = 404; corpo = caixaErro('Não encontramos esse código. Confira se digitou todas as letras e números.'); }
      else {
        const ev = db.prepare('SELECT status, local, descricao, criado_em FROM frete_eventos WHERE frete_id=? ORDER BY id DESC').all(f.id);
        corpo = html`<article class="resultado"><header class="ficha"><p>${f.codigo}</p><h2>${f.origem} <span aria-label="para">→</span> ${f.destino}</h2>
          <p class="agora"><strong>${STATUS_FRETE[f.status]}</strong>${f.previsao_entrega && !['entregue', 'cancelado'].includes(f.status) ? html` <span>Previsão de entrega: ${dataBR(f.previsao_entrega)}</span>` : ''}</p></header>
          <ol class="estrada">${ev.map((e) => html`<li><strong>${STATUS_FRETE[e.status]}</strong>${e.local ? html`<span>${e.local}</span>` : ''}${e.descricao ? html`<span>${e.descricao}</span>` : ''}<time datetime="${e.criado_em}">${dataHoraBR(e.criado_em)}</time></li>`)}</ol></article>`;
      }
    }
    res.status(status).send(layoutSite(cfg, 'Rastreio', html`<section class="faixa bloco estreita"><h1>Rastrear carga</h1>
      <p>O código começa com LT e foi enviado quando o transporte foi confirmado.</p>${formRastreio(codigo)}${corpo}</section>`).toString());
  });

  r.get('/privacidade', (req, res) => {
    const cfg = lerConfig(db);
    res.send(layoutSite(cfg, 'Privacidade', html`<section class="faixa bloco estreita texto"><h1>Privacidade</h1>
      <h2>O que coletamos</h2><p>No pedido de cotação, guardamos o que você preenche: nome, contato, empresa e dados da carga.</p>
      <h2>Para que usamos</h2><p>Para responder ao pedido, prestar o serviço de transporte e cumprir obrigações legais e fiscais.</p>
      <h2>O que aparece no rastreio</h2><p>Quem tem o código vê as cidades, a situação e a previsão de entrega. Nome do cliente e valores não aparecem.</p>
      <h2>Cookies</h2><p>As páginas públicas não usam cookies. A área da empresa usa apenas os necessários para o acesso da equipe.</p>
      <h2>Seus direitos</h2><p>Você pode pedir acesso, correção ou exclusão dos seus dados${cfg.email ? html` pelo e-mail <a href="mailto:${cfg.email}">${cfg.email}</a>` : ' pelos nossos canais de atendimento'}, conforme a Lei Geral de Proteção de Dados.</p></section>`).toString());
  });
  return r;
}
