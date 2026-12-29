// Melhorias opcionais: o sistema funciona inteiro sem este arquivo.
if (matchMedia('(max-width: 800px)').matches) document.querySelector('.menu')?.removeAttribute('open');

document.addEventListener('submit', (e) => {
  const f = e.target;
  if (f.dataset.confirmar && !confirm(f.dataset.confirmar)) return e.preventDefault();
  if (f.method !== 'post') return;
  if (f.dataset.enviado) return e.preventDefault(); // evita lançar duas vezes com clique duplo
  f.dataset.enviado = '1';
});
addEventListener('pageshow', () => document.querySelectorAll('form[data-enviado]').forEach((f) => delete f.dataset.enviado));

function ligarGraficos() {
 for (const g of document.querySelectorAll('.grafico')) {
  let balao;
  const sair = () => { balao?.remove(); balao = null; };
  const mostrar = (e) => {
    sair();
    const mes = e.currentTarget, [titulo, ...linhas] = mes.dataset.dica.split('|');
    balao = document.createElement('div'); balao.className = 'balao';
    const b = document.createElement('b'); b.textContent = titulo; balao.append(b);
    for (const l of linhas) { const s = document.createElement('span'); s.textContent = l; balao.append(s); }
    g.append(balao);
    const a = mes.querySelector('.alvo').getBoundingClientRect(), c = g.getBoundingClientRect(), m = balao.offsetWidth / 2;
    balao.style.left = Math.min(Math.max(a.left + a.width / 2 - c.left, m), c.width - m) + 'px';
  };
  for (const m of g.querySelectorAll('.mes')) {
    m.addEventListener('pointerenter', mostrar); m.addEventListener('focus', mostrar);
    m.addEventListener('pointerleave', sair); m.addEventListener('blur', sair);
  }
}
}
ligarGraficos();
