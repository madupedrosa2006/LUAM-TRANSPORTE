import express from 'express';
import { fileURLToPath } from 'node:url';
import { rotasSite, layoutSite } from './paginas/site.js';
import { rotasPainel } from './paginas/painel.js';
import { lerConfig } from './regras.js';
import { html } from './util.js';

const raiz = (p) => fileURLToPath(new URL('../' + p, import.meta.url));

export function criarApp(db, { proxies = 0, cookieSeguro = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', proxies);
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
    });
    if (cookieSeguro) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.get('/saude', (req, res) => { db.prepare('SELECT 1').get(); res.send('ok'); });
  app.use(express.static(raiz('public'), { maxAge: '1h' }));
  app.use('/fontes', express.static(raiz('node_modules/@fontsource-variable/overpass/files'), { maxAge: '30d' }));
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));
  app.use(rotasSite(db));
  app.use(rotasPainel(db, { cookieSeguro }));

  const pagina = (res, codigo, titulo, texto) => res.status(codigo).send(layoutSite(lerConfig(db), titulo,
    html`<section class="faixa bloco estreita"><h1>${titulo}</h1><p>${texto}</p><p><a class="botao" href="/">Voltar ao início</a></p></section>`).toString());
  app.use((req, res) => pagina(res, 404, 'Página não encontrada', 'O endereço pode ter mudado ou estar incompleto.'));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const codigo = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (codigo === 500) console.error(err);
    if (codigo === 403) return pagina(res, 403, 'Acesso não permitido', err.message);
    pagina(res, codigo, 'Algo deu errado', codigo === 500 ? 'O erro foi registrado. Tente de novo em instantes.' : 'Não foi possível entender o pedido.');
  });
  return app;
}
