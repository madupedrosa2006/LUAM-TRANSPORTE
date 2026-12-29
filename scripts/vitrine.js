// Gera uma cópia navegável, só de leitura, a partir do "npm run demo" que estiver no ar.
// Uso: node scripts/vitrine.js http://localhost:3000 pasta-de-saida
import { mkdirSync, writeFileSync, cpSync } from 'node:fs';
const [, , base, saida] = process.argv;
const html = (r) => r.text();
const entrar = await fetch(base + '/entrar', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ email: 'admin@exemplo.com', senha: 'demonstracao' }) });
const cookie = entrar.headers.getSetCookie()[0].split(';')[0];
const fila = ['/', '/painel'], vistos = new Set(fila), paginas = [];
while (fila.length && paginas.length < 400) {
  const p = fila.shift();
  const r = await fetch(base + p, { headers: { cookie }, redirect: 'manual' });
  if (r.status !== 200 || !r.headers.get('content-type').includes('html')) continue;
  const t = await html(r), corpo = t.match(/<body([^>]*)>([\s\S]*)<\/body>/);
  for (const [, h] of t.matchAll(/href="([^"]+)"/g)) {
    const u = new URL(h.replaceAll('&amp;', '&'), base + p), k = u.pathname + u.search;
    // Na agenda, só as semanas vizinhas; senão a cópia não teria fim.
    const longe = u.searchParams.get('dia') && Math.abs(new Date(u.searchParams.get('dia')) - Date.now()) > 16 * 864e5;
    if (u.origin === base && !vistos.has(k) && !longe && !/\.(css|png|webp|js|csv)$/.test(u.pathname)) { vistos.add(k); fila.push(k); }
  }
  paginas.push({ p, painel: t.includes('/painel.css'), cl: corpo[1].match(/class="([^"]*)"/)?.[1] ?? '',
    h: corpo[2].replace(/<input type="hidden" name="_csrf"[^>]*>/g, '').replaceAll('src="/logo.webp"', 'src="logo.webp"').replace(/\n\s+/g, '\n') });
}
mkdirSync(saida, { recursive: true });
writeFileSync(saida + '/paginas.json', '[\n' + paginas.map((x) => JSON.stringify(x)).join(',\n') + '\n]');
for (const f of ['site.css', 'painel.css', 'painel.js', 'logo.webp']) cpSync('public/' + f, `${saida}/${f}`);
const { readFileSync } = await import('node:fs');
writeFileSync(saida + '/base.css', readFileSync('public/base.css', 'utf8').replace(/\/fontes\/[^)]*\/([^/)]+\.woff2)/g, '$1'));
for (const f of ['figtree/files/figtree-latin-wght-normal.woff2', 'archivo/files/archivo-latin-wdth-italic.woff2']) cpSync('node_modules/@fontsource-variable/' + f, `${saida}/${f.split('/').at(-1)}`);
writeFileSync(saida + '/index.html', `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LUAM Transportes: demonstração</title>
<meta name="claude:search" content="Demonstração navegável do site público e do sistema de gestão da LUAM Transportes, com dados inventados. Dá para abrir cotações, fretes, agenda dos caminhões, contratos, financeiro e relatórios. Azul-marinho e laranja. Nada é salvo.">
<link rel="stylesheet" href="base.css"><link rel="stylesheet" href="site.css" id="css-site"><link rel="stylesheet" href="painel.css" id="css-painel" disabled>
<style>#faixa{background:#ffe8d6;color:#00143c;display:flex;flex-wrap:wrap;gap:.4rem 1rem;align-items:center;justify-content:center;padding:.5rem 1rem;font-size:.92rem}#faixa button{min-height:2.75rem;padding:.3rem 1rem;border:1px solid #00143c;border-radius:4px;background:#fff;font-weight:700;cursor:pointer}#faixa button[aria-pressed=true]{background:#00143c;color:#fff}
#recado{position:fixed;left:50%;bottom:1.5rem;transform:translateX(-50%);background:#00143c;color:#fff;border:2px solid #ff6600;padding:.8rem 1.2rem;border-radius:6px;max-width:min(90vw,30rem);z-index:20}#recado[hidden]{display:none}
#tela.entrada{min-height:90vh}</style></head><body>
<div id="faixa"><span>Demonstração com dados inventados. Nada é salvo.</span><button data-ir="/">Site público</button><button data-ir="/painel">Sistema privado</button></div>
<div id="tela"><p style="padding:2rem">Carregando a demonstração.</p></div><div id="recado" role="status" hidden></div>
<script src="painel.js"></script>
<script>{
const tela = document.getElementById('tela'), recado = document.getElementById('recado');
let paginas = new Map(), porHash = new Map(), atual = '/', some;
const slug = (p) => 'p-' + (p.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'inicio');
const avisar = (t) => { recado.textContent = t; recado.hidden = false; clearTimeout(some); some = setTimeout(() => { recado.hidden = true; }, 4000); };
const mostrar = (p) => {
  const x = paginas.get(p); if (!x) return;
  atual = p;
  document.getElementById('css-site').disabled = x.painel; document.getElementById('css-painel').disabled = !x.painel;
  // Conteúdo gerado e escapado pelo próprio sistema.
  tela.className = x.cl; tela.innerHTML = x.h;
  if (matchMedia('(max-width: 800px)').matches) tela.querySelector('.menu')?.removeAttribute('open');
  for (const b of document.querySelectorAll('[data-ir]')) b.setAttribute('aria-pressed', String((b.dataset.ir === '/painel') === x.painel));
  ligarGraficos(); scrollTo(0, 0);
};
const ir = (p) => {
  if (p === '/entrar') p = '/painel';
  if (!paginas.has(p)) return avisar('Esta parte não está incluída na demonstração.');
  if (location.hash === '#' + slug(p)) mostrar(p); else location.hash = slug(p);
};
const daHash = () => mostrar(porHash.get(location.hash.slice(1)) ?? '/painel');
addEventListener('hashchange', daHash);
addEventListener('click', (e) => {
  const b = e.target.closest('[data-ir]'); if (b) return ir(b.dataset.ir);
  const a = e.target.closest('#tela a'); if (!a) return;
  const h = a.getAttribute('href');
  if (/^(https?:|mailto:|tel:)/.test(h)) { e.preventDefault(); return avisar('Na versão real, este link abre o contato do cliente.'); }
  e.preventDefault();
  if (/\\.csv/.test(h)) return avisar('Na versão real, este botão baixa a planilha.');
  const u = new URL(h, 'http://x' + atual), alvo = u.pathname + u.search;
  if (alvo !== atual) { if (!paginas.has(alvo)) return ir(alvo); history.pushState(null, '', '#' + slug(alvo)); mostrar(alvo); }
  if (u.hash) document.querySelector(u.hash)?.scrollIntoView();
}, true);
addEventListener('submit', (e) => {
  e.preventDefault(); e.stopImmediatePropagation();
  const f = e.target, acao = f.getAttribute('action') ?? '';
  if (acao === '/entrar') return ir('/painel');
  if (acao === '/painel/sair') return ir('/');
  if (acao === '/rastreio') {
    const c = '/rastreio?codigo=' + f.codigo.value.trim().toUpperCase();
    return paginas.has(c) ? ir(c) : avisar('Na demonstração, use o código de um frete que aparece no sistema.');
  }
  avisar(f.method === 'get' ? 'Os filtros funcionam na versão real.' : 'Na versão real, isto seria salvo. Aqui nada é gravado.');
}, true);
fetch('paginas.json').then((r) => r.json()).then((l) => {
  for (const x of l) { paginas.set(x.p, x); porHash.set(slug(x.p), x.p); }
  daHash();
}).catch(() => { tela.textContent = 'Não foi possível carregar a demonstração. Recarregue a página.'; });
}</script></body></html>`);
console.log(paginas.length + ' páginas');
