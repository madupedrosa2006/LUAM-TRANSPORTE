import { abrirBanco, inserir } from './src/db.js';
import { criarApp } from './src/app.js';
import { hashSenha, SENHA_MINIMA } from './src/seguranca.js';
import { agora } from './src/util.js';
import { gerarCobrancas } from './src/regras.js';

const { PORT = 3000, BANCO = 'dados/luam.db', ADMIN_EMAIL, ADMIN_SENHA, PROXIES = '0', NODE_ENV } = process.env;
const db = abrirBanco(BANCO);

// Primeiro acesso: cria o administrador a partir das variáveis de ambiente.
if (!db.prepare('SELECT 1 FROM usuarios').get()) {
  if (ADMIN_EMAIL && (ADMIN_SENHA?.length ?? 0) >= SENHA_MINIMA) {
    inserir(db, 'usuarios', { nome: 'Administração', email: ADMIN_EMAIL, senha_hash: await hashSenha(ADMIN_SENHA), papel: 'admin', criado_em: agora() });
    console.log('Administrador criado. Entre em /entrar e troque a senha.');
  } else {
    console.warn(`Nenhum usuário cadastrado. Defina ADMIN_EMAIL e ADMIN_SENHA (mínimo de ${SENHA_MINIMA} caracteres) e reinicie.`);
  }
}

// Cobranças mensais dos contratos: confere ao ligar e a cada 6 horas.
const cobrar = () => { try { gerarCobrancas(db); } catch (e) { console.error('Falha ao gerar cobranças', e); } };
cobrar();
setInterval(cobrar, 6 * 3600 * 1000).unref();

const servidor = criarApp(db, { proxies: Number(PROXIES), cookieSeguro: NODE_ENV === 'production' })
  .listen(PORT, (erro) => { if (erro) throw erro; console.log(`LUAM Transportes no ar: http://localhost:${PORT}`); });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => servidor.close(() => { db.close(); process.exit(0); }));
