// Copia o banco com segurança, mesmo com o sistema no ar: npm run backup
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
const origem = process.env.BANCO ?? 'dados/luam.db', pasta = process.env.PASTA_BACKUP ?? 'dados/backup';
mkdirSync(pasta, { recursive: true });
const destino = `${pasta}/luam-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
await new Database(origem, { fileMustExist: true }).backup(destino);
console.log('Backup salvo em ' + destino);
