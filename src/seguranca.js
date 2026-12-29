import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { agora } from './util.js';
import { inserir } from './db.js';

const scryptA = promisify(scrypt);
const DURACAO = 12 * 60 * 60 * 1000;
const sha = (t) => createHash('sha256').update(t).digest('hex');
export const SENHA_MINIMA = 10;

export async function hashSenha(senha) {
  const sal = randomBytes(16);
  return sal.toString('hex') + ':' + (await scryptA(senha, sal, 64)).toString('hex');
}
export async function conferirSenha(senha, guardado) {
  const [sal, h] = guardado.split(':');
  return timingSafeEqual(await scryptA(senha, Buffer.from(sal, 'hex'), 64), Buffer.from(h, 'hex'));
}
const HASH_FALSO = await hashSenha(randomBytes(16).toString('hex'));

export async function autenticar(db, email, senha) {
  const u = db.prepare('SELECT * FROM usuarios WHERE email=? AND ativo=1').get(email);
  // Compara mesmo sem usuário, para o tempo de resposta não revelar quais e-mails existem.
  const ok = await conferirSenha(senha, u?.senha_hash ?? HASH_FALSO);
  return ok && u ? u : null;
}

export function criarSessao(db, usuarioId) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessoes WHERE expira_em < ?').run(Date.now());
  inserir(db, 'sessoes', {
    token_hash: sha(token), usuario_id: usuarioId,
    csrf: randomBytes(24).toString('base64url'), expira_em: Date.now() + DURACAO,
  });
  return token;
}
export const lerSessao = (db, token) => token && db.prepare(`
  SELECT u.id, u.nome, u.email, u.papel, s.csrf, s.token_hash FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id
  WHERE s.token_hash=? AND s.expira_em>? AND u.ativo=1`).get(sha(token), Date.now());

export const lerCookie = (req, nome) => (req.headers.cookie ?? '').split(/;\s*/)
  .find((p) => p.startsWith(nome + '='))?.slice(nome.length + 1);

/** Limite simples por chave, em memória. Suficiente para um único servidor. */
export function limitador(maximo, janelaMs) {
  const m = new Map();
  return {
    permitido(chave) {
      const t = Date.now();
      if (m.size > 5000) for (const [k, v] of m) if (v.ate < t) m.delete(k);
      const r = m.get(chave);
      if (!r || r.ate < t) { m.set(chave, { n: 1, ate: t + janelaMs }); return true; }
      return ++r.n <= maximo;
    },
    limpar: (chave) => m.delete(chave),
  };
}

export const registrar = (db, usuarioId, acao) =>
  inserir(db, 'historico', { usuario_id: usuarioId, acao, criado_em: agora() });
